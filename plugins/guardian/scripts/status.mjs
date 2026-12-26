#!/usr/bin/env node
// status.mjs —— /guardian:status 看板数据源（用户手动调用，不挂在 hook 事件上）。
//
// 读 .claude/logs/hook/ 出失败循环状态：最近失败签名提醒、活跃会话失败计数、日志开关。
// 只读不写；日志缺失如实输出「暂无记录」；任何异常打错误信息并 exit 1（工具脚本如实报错，非 hook）。
// 用法：node status.mjs（无参数；GUARDIAN_LOG_DIR 重定向与 hook 侧同链）。
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd()
const override = String(process.env.GUARDIAN_LOG_DIR || '').trim()
const dir = override || join(root, '.claude', 'logs', 'hook')

function readFileJsonl(p) {
  const lines = []
  if (!existsSync(p)) return lines
  for (const line of readFileSync(p, 'utf8').split('\n')) {
    const s = line.trim()
    if (!s) continue
    try {
      lines.push(JSON.parse(s))
    } catch {
      /* 跳过损坏行 */
    }
  }
  return lines
}

/** 读 sessions/<YYYYMMDDHHMMSS>-<session_id>/<生产者>.jsonl（含 .1 轮转），返回全部事件行。 */
function readSessionEvents() {
  const sessionsDir = join(dir, 'sessions')
  if (!existsSync(sessionsDir)) return []
  const lines = []
  for (const sidDir of readdirSync(sessionsDir)) {
    const sd = join(sessionsDir, sidDir)
    let names
    try {
      names = readdirSync(sd)
    } catch {
      continue
    }
    for (const f of names) {
      if (!f.endsWith('.jsonl') && !f.endsWith('.jsonl.1')) continue
      lines.push(...readFileJsonl(join(sd, f)))
    }
  }
  lines.sort((a, b) => String(a.timestamp || a.ts).localeCompare(String(b.timestamp || b.ts)))
  return lines
}

function fmt(ts) {
  return String(ts || '')
    .replace('T', ' ')
    .slice(0, 19)
}

try {
  if (!existsSync(dir)) {
    console.log(
      `guardian：暂无运行记录（${dir} 不存在）。\n日志采集：${String(process.env.GUARDIAN_LOG || 'on') === 'off' ? '已关闭' : '开启'}。`,
    )
    process.exit(0)
  }
  const events = readSessionEvents()
  const out = []
  out.push(`guardian 状态 —— ${dir}`)
  out.push(`日志采集：${String(process.env.GUARDIAN_LOG || 'on') === 'off' ? '已关闭' : '开启'}`)

  const sigs = events
    .filter(
      (e) =>
        e.hook === 'loop-sentinel' &&
        e.action === 'warn' &&
        (e.failure_command || e.failure_error || e.sig),
    )
    .slice(-10)
  if (sigs.length > 0) {
    out.push('\n最近反复失败提醒（新→旧）：')
    for (const e of sigs.reverse()) {
      const what = e.failure_command ? `${e.failure_command} → ${e.failure_error || ''}` : e.sig
      out.push(`  [${fmt(e.timestamp || e.ts)}] 连续失败 ${e.failure_count ?? e.count ?? '?'} 次  ${what}`)
    }
  } else {
    out.push('\n反复失败：暂无提醒记录')
  }

  const sessionsDir = join(dir, 'sessions')
  if (existsSync(sessionsDir)) {
    const states = []
    for (const sidDir of readdirSync(sessionsDir)) {
      const statePath = join(sessionsDir, sidDir, 'guardian-state.json')
      if (!existsSync(statePath)) continue
      let count = 0
      try {
        const st = JSON.parse(readFileSync(statePath, 'utf8'))
        count = Object.keys(st.failure_signatures || st.sigs || {}).length
      } catch {
        /* 跳过损坏状态 */
      }
      states.push({ dir: sidDir, count })
    }
    if (states.length > 0) {
      out.push(`\n活跃会话 ${states.length} 个（最近 3 个）：`)
      for (const s of states.slice(0, 3)) out.push(`  ${s.dir}  反复失败签名 ${s.count} 组`)
    }
  }

  console.log(out.join('\n'))
  process.exit(0)
} catch (err) {
  console.error(`guardian status 失败：${err?.message || err}`)
  process.exit(1)
}
