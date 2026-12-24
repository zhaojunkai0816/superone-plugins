#!/usr/bin/env node
/**
 * 证据台账核对（零依赖）。
 *
 * 解析 <workspace>/EVIDENCE.md 的 `| E... |` 表格，统计 observed/derived/inferred/claimed，
 * 校验原始引用是否存在。--strict 在存在未升级的 claimed、缺失原始引用或非法枚举时 exit 2。
 *
 * 用法：
 *   node scripts/evidence-summary.mjs <workspace> [--strict] [--json]
 *
 * 退出码：0 无阻塞问题；2 strict 命中问题；1 文件/解析错误。
 */

import { existsSync, readFileSync, statSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'

const HELP = `用法: node scripts/evidence-summary.mjs <workspace> [--strict] [--json]

读取 <workspace>/EVIDENCE.md，统计证据等级并校验原始引用。
--strict：存在未升级的 claimed / 缺失原始引用 / 非法枚举时 exit 2。`

const LEVELS = new Set(['observed', 'derived', 'inferred', 'claimed'])
const SOURCES = new Set([
  'tool-output',
  'request-replay',
  'screenshot',
  'db-record',
  'operator-input',
  'subagent-report',
])
const PATH_LIKE = /[\\/]|\.[a-z0-9]{2,6}$/i

function splitRow(line) {
  const trimmed = line.trim()
  if (!trimmed.startsWith('|')) return null
  const cells = trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())
  if (cells.length < 8) return null
  return cells
}

function isSeparator(cells) {
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell))
}

/**
 * 解析 <workspace>/EVIDENCE.md 证据台账：统计四级证据数量并逐条校验等级/来源/原始引用。
 * @param {string} workspace - 证据台账所在工作区目录（内含 EVIDENCE.md）。
 * @returns {object} 汇总结果：ok/counts/rows/issues/blocking_issue_count/exit_code。
 */
export function summarize(workspace) {
  const file = join(workspace, 'EVIDENCE.md')
  if (!existsSync(file)) {
    return { ok: false, error: `找不到证据台账: ${file}`, exit_code: 1 }
  }
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    return { ok: false, error: `读取失败: ${String(error.message || error)}`, exit_code: 1 }
  }

  const rows = []
  const issues = []
  const counts = { observed: 0, derived: 0, inferred: 0, claimed: 0, total: 0 }

  for (const line of text.split(/\r?\n/)) {
    const cells = splitRow(line)
    if (!cells || isSeparator(cells)) continue
    if (!/^E\d{3,}$/i.test(cells[0])) continue
    const [evId, phase, operation, result, level, source, limitations, rawRef, support] = cells
    const row = {
      ev_id: evId,
      phase,
      operation,
      result,
      level,
      source,
      limitations,
      raw_ref: rawRef,
      support,
    }
    rows.push(row)
    counts.total += 1

    if (!LEVELS.has(level)) {
      issues.push({
        ev_id: evId,
        kind: 'invalid_level',
        message: `非法等级 "${level}"（允许 observed/derived/inferred/claimed）`,
      })
    } else {
      counts[level] += 1
      if (level === 'claimed') {
        issues.push({
          ev_id: evId,
          kind: 'unverified_claim',
          message: 'claimed 未升级为 observed；报告前必须核实或明确标未核实',
        })
      }
    }
    if (!SOURCES.has(source)) {
      issues.push({ ev_id: evId, kind: 'invalid_source', message: `非法来源 "${source}"` })
    }
    if (!rawRef || rawRef === '-') {
      issues.push({ ev_id: evId, kind: 'missing_raw_ref', message: '缺少原始引用（不能为空或 -）' })
    } else if (PATH_LIKE.test(rawRef) && !/^subagent:/i.test(rawRef)) {
      const target = isAbsolute(rawRef) ? rawRef : join(workspace, rawRef)
      try {
        if (!existsSync(target) || !statSync(target).isFile()) {
          issues.push({
            ev_id: evId,
            kind: 'raw_ref_not_found',
            message: `原始引用不存在: ${rawRef}`,
          })
        }
      } catch {
        issues.push({
          ev_id: evId,
          kind: 'raw_ref_not_found',
          message: `原始引用不可读: ${rawRef}`,
        })
      }
    }
  }

  if (counts.total === 0) {
    issues.push({
      ev_id: '-',
      kind: 'empty_ledger',
      message: '证据台账没有 E 开头的行；确认表格格式与 ev_id',
    })
  }

  return {
    ok: true,
    workspace,
    file,
    counts,
    rows,
    issues,
    blocking_issue_count: issues.length,
    exit_code: 0,
  }
}

/**
 * 汇总结果渲染为人读文本（含分级统计与问题处理指引）。
 * @param {object} summary - summarize() 返回的汇总对象。
 * @returns {string} 终端可读报告文本。
 */
export function renderHuman(summary) {
  if (!summary.ok) return summary.error
  const lines = [
    '== 证据台账核对 ==',
    `工作区: ${summary.workspace}`,
    `证据条数: ${summary.counts.total}（observed ${summary.counts.observed} / derived ${summary.counts.derived} / inferred ${summary.counts.inferred} / claimed ${summary.counts.claimed}）`,
    `未闭环: claimed ${summary.counts.claimed} / inferred ${summary.counts.inferred}`,
    '',
  ]
  if (summary.issues.length === 0) {
    lines.push('[PASS] 无问题：没有未升级的 claimed，原始引用齐全。')
  } else {
    lines.push(`[WARN] 发现 ${summary.issues.length} 个问题：`)
    for (const issue of summary.issues) {
      lines.push(`  - [${issue.ev_id}] ${issue.kind}: ${issue.message}`)
    }
    lines.push(
      '',
      '处理：claimed 必须亲自复现后另记 observed 证据并注明支撑 ID；缺失引用补落 runs/ 文件；inferred 在报告中标注。',
    )
  }
  return lines.join('\n')
}

/**
 * 解析命令行参数（首个非选项参数为 workspace）。
 * @param {string[]} [argv] - 参数列表（缺省取 process.argv.slice(2) 由调用方传入）。
 * @returns {object} 选项对象：workspace/strict/json/help。
 */
export function parseArgs(argv = []) {
  const options = { workspace: '', strict: false, json: false, help: false }
  for (const arg of argv) {
    if (arg === '--strict') options.strict = true
    else if (arg === '--json') options.json = true
    else if (arg === '--help' || arg === '-h') options.help = true
    else if (!arg.startsWith('-') && !options.workspace) options.workspace = arg
  }
  return options
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help || !options.workspace) {
    console.log(HELP)
    if (!options.workspace) process.exitCode = 1
    return
  }
  const summary = summarize(options.workspace)
  if (options.strict && summary.ok && summary.issues.length > 0) summary.exit_code = 2
  console.log(options.json ? JSON.stringify(summary, null, 2) : renderHuman(summary))
  process.exitCode = summary.exit_code
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main()
