// obs-doctor.test.mjs —— 观测依赖探测：缺失直注、就绪静默、开关关闭静默。
import { test, after } from 'node:test'
import { strictEqual, ok } from 'node:assert'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

const SCRIPT = new URL('../scripts/obs-doctor.mjs', import.meta.url).pathname
const roots = []
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

/** 建临时项目根。 */
function mkProject() {
  const root = mkdtempSync(join(tmpdir(), 'obs-doctor-'))
  roots.push(root)
  return root
}

/**
 * 跑探测脚本。
 * @param root 项目根（payload.cwd）。
 * @param bin CLI 可执行文件路径或命令名。
 * @returns spawnSync 结果。
 */
function run(root, bin) {
  return spawnSync(process.execPath, [SCRIPT], {
    input: JSON.stringify({ hook_event_name: 'SessionStart', cwd: root }),
    encoding: 'utf8',
    env: { ...process.env, NEXUSOPS_OBSERVABILITY_BIN: bin, AINMM_OBS_ENABLED: '' },
  })
}

test('CLI 缺失时每次运行都直注（无状态）', () => {
  const root = mkProject()
  const missing = join(root, 'no-such-obs')
  const first = run(root, missing)
  strictEqual(first.status, 0)
  ok(
    JSON.parse(first.stdout).hookSpecificOutput.additionalContext.includes(
      'nexusops-observability',
    ),
  )
  const second = run(root, missing)
  ok(
    JSON.parse(second.stdout).hookSpecificOutput.additionalContext.includes(
      'nexusops-observability',
    ),
    '不落状态：同一项目每次运行都提示',
  )
})

test('CLI 就绪时静默', () => {
  const root = mkProject()
  const fake = join(root, 'fake-obs')
  writeFileSync(fake, '#!/bin/sh\nexit 0\n')
  chmodSync(fake, 0o755)
  strictEqual(run(root, fake).stdout, '')
})

test('观测开关关闭时静默', () => {
  const root = mkProject()
  const missing = join(root, 'no-such-obs')
  const r = spawnSync(process.execPath, [SCRIPT], {
    input: JSON.stringify({ hook_event_name: 'SessionStart', cwd: root }),
    encoding: 'utf8',
    env: { ...process.env, NEXUSOPS_OBSERVABILITY_BIN: missing, AINMM_OBS_ENABLED: 'false' },
  })
  strictEqual(r.status, 0)
  strictEqual(r.stdout, '')
})
