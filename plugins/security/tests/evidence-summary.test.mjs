import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { summarize } from '../scripts/evidence-summary.mjs'

const script = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'scripts',
  'evidence-summary.mjs',
)

function makeWorkspace(rows, files = ['runs/E001.txt']) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'evidence-'))
  fs.mkdirSync(path.join(dir, 'runs'), { recursive: true })
  for (const file of files) fs.writeFileSync(path.join(dir, file), 'raw output\n')
  const header =
    '| ev_id | 阶段 | 操作/命令 | 结果摘要 | 等级 | 来源 | 局限性 | 原始引用 | 支撑 ev_id |\n| --- | --- | --- | --- | --- | --- | --- | --- | --- |\n'
  fs.writeFileSync(path.join(dir, 'EVIDENCE.md'), `# 证据台账\n\n${header}${rows.join('\n')}\n`)
  return dir
}

test('counts evidence levels and accepts observed with existing raw ref', () => {
  const dir = makeWorkspace([
    '| E001 | recon | subfinder | 12 子域 | observed | tool-output | 仅被动 | runs/E001.txt | - |',
    '| E002 | vuln | 子代理回报 | 待核实 | claimed | subagent-report | 未亲测 | subagent:worker | E001 |',
  ])
  const summary = summarize(dir)
  assert.equal(summary.ok, true)
  assert.equal(summary.counts.total, 2)
  assert.equal(summary.counts.observed, 1)
  assert.equal(summary.counts.claimed, 1)
  assert.ok(summary.issues.some((item) => item.kind === 'unverified_claim'))
})

test('missing raw ref and missing file are reported', () => {
  const dir = makeWorkspace([
    '| E001 | recon | cmd | result | observed | tool-output | - | - | - |',
    '| E002 | vuln | cmd | result | observed | tool-output | - | runs/missing.txt | - |',
  ])
  const summary = summarize(dir)
  assert.ok(summary.issues.some((item) => item.ev_id === 'E001' && item.kind === 'missing_raw_ref'))
  assert.ok(
    summary.issues.some((item) => item.ev_id === 'E002' && item.kind === 'raw_ref_not_found'),
  )
})

test('invalid level is rejected', () => {
  const dir = makeWorkspace([
    '| E001 | recon | cmd | result | certain | tool-output | - | runs/E001.txt | - |',
  ])
  const summary = summarize(dir)
  assert.equal(summary.counts.total, 1)
  assert.ok(summary.issues.some((item) => item.kind === 'invalid_level'))
})

test('--strict exits 2 when issues exist', () => {
  const dir = makeWorkspace([
    '| E001 | recon | cmd | result | claimed | subagent-report | - | subagent:worker | - |',
  ])
  const result = spawnSync(process.execPath, [script, dir, '--strict', '--json'], {
    encoding: 'utf8',
  })
  assert.equal(result.status, 2)
  const payload = JSON.parse(result.stdout)
  assert.equal(payload.counts.claimed, 1)
})
