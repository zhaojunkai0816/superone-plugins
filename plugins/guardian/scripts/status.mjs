#!/usr/bin/env node
// status.mjs —— /guardian:status 看板数据源（用户手动调用，不挂在 hook 事件上）。
//
// 读 .claude/logs/hook/ 出守卫状态：最近失败签名 top、改动流、活跃会话、交接与租约、开关状态。
// 只读不写；日志缺失如实输出「暂无记录」；任何异常打错误信息并 exit 1（工具脚本如实报错，非 hook）。
// hook 流水与异常留痕的人读查看在驾驶舱 hooks 页，本脚本不重复承担。
// 用法：node status.mjs（无参数；GUARDIAN_LOG_DIR 重定向与 hook 侧同链）。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { readLeases } from './ownership.mjs'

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

  // 失败签名 top（按最近连败计数；兼容历史 sig / count 字段）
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
      out.push(
        `  [${fmt(e.timestamp || e.ts)}] 连续失败 ${e.failure_count ?? e.count ?? '?'} 次  ${what}`,
      )
    }
  } else {
    out.push('\n反复失败：暂无提醒记录')
  }

  // 跨会话改动流（并发硬门的数据源；明细看 guardian-file-changes.jsonl）
  const changes = readFileJsonl(join(dir, 'guardian-file-changes.jsonl'))
  if (changes.length > 0) {
    const last = changes[changes.length - 1]
    out.push(`\n改动流：累计 ${changes.length} 条写入（最近 ${fmt(last.timestamp || last.ts)}）`)
  } else {
    out.push('\n改动流：暂无记录')
  }

  // 活跃会话状态（sessions/<YYYYMMDDHHMMSS>-<session_id>/guardian-state.json）
  const sessionsDir = join(dir, 'sessions')
  if (existsSync(sessionsDir)) {
    const states = []
    for (const sidDir of readdirSync(sessionsDir)) {
      const statePath = join(sessionsDir, sidDir, 'guardian-state.json')
      if (!existsSync(statePath)) continue
      let files = 0
      let sigs2 = 0
      try {
        const st = JSON.parse(readFileSync(statePath, 'utf8'))
        files = (st.changed_files || st.changedFiles || []).length
        sigs2 = Object.keys(st.failure_signatures || st.sigs || {}).length
      } catch {
        /* 跳过损坏状态 */
      }
      states.push({ dir: sidDir, files, sigs2, mtime: statSync(statePath).mtimeMs })
    }
    states.sort((a, b) => b.mtime - a.mtime)
    if (states.length > 0) {
      out.push(`\n活跃会话 ${states.length} 个（最近 3 个）：`)
      for (const s of states.slice(0, 3))
        out.push(`  ${s.dir}  反复失败签名 ${s.sigs2} 组 / 已改文件 ${s.files}`)
    }
  }

  // 会话交接（handoff）：现存交接文件 + 触发链聚合（强制交接 / 接手指路 / 压缩兜底 / 拉起后继）
  const handoffDir = join(root, '.claude', 'handoff')
  const handoffFiles = []
  try {
    for (const f of readdirSync(handoffDir)) {
      if (!/^handoff[\w.-]*\.md$/i.test(f)) continue
      try {
        const text = readFileSync(join(handoffDir, f), 'utf8')
        const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)
        const pick = (k) =>
          m ? (m[1].match(new RegExp(`^${k}:\\s*(\\S+)\\s*$`, 'm')) || [])[1] || '?' : '?'
        handoffFiles.push({
          f,
          status: pick('status'),
          from: pick('from'),
          delivery: pick('delivery'),
        })
      } catch {
        /* 跳过损坏文件 */
      }
    }
  } catch {
    /* 目录不存在 = 无交接 */
  }
  const actives = handoffFiles.filter((h) => h.status === 'active')
  const blocked = handoffFiles.filter((h) => h.status === 'blocked')
  const hardBlocks = events.filter((e) => e.action === 'handoff').length
  const resumes = events.filter((e) => e.action === 'handoff-resume').length
  const compactBlocks = events.filter(
    (e) => e.hook === 'handoff-guard' && e.action === 'block',
  ).length
  let spawns = 0
  const handoffLogRoot = join(root, '.claude', 'logs', 'handoff')
  try {
    for (const d of readdirSync(handoffLogRoot)) {
      spawns += readFileJsonl(join(handoffLogRoot, d, 'events.jsonl')).filter(
        (e) => e.event === 'spawn',
      ).length
    }
  } catch {
    /* 无审计目录 */
  }
  out.push(
    `\n会话交接：${actives.length} 份待续接 · ${blocked.length} 份 blocked / 共 ${handoffFiles.length} 份（${handoffDir}）；` +
      `强制交接 ${hardBlocks} 次 · 接手指路 ${resumes} 次 · 压缩兜底 ${compactBlocks} 次 · 已拉起后继 ${spawns} 次`,
  )
  for (const h of actives) {
    out.push(
      `  待续接：${h.f}（来自会话 ${h.from || '?'}，delivery=${h.delivery || 'none'}）——新会话开工时自动指路，也可手动调 handoff.sh spawn`,
    )
  }
  for (const h of blocked) {
    out.push(`  blocked：${h.f}（来自会话 ${h.from || '?'}）——解除时跑 handoff.sh activate ${h.f}`)
  }

  // 交付/规格工作空间租约（他人持有时新会话写入会收到提醒或拒绝）
  const leases = readLeases(dir)
  const leaseKeys = Object.keys(leases).sort()
  if (leaseKeys.length > 0) {
    out.push(`\n工作空间租约 ${leaseKeys.length} 个：`)
    for (const key of leaseKeys.slice(0, 10)) {
      const l = leases[key] || {}
      out.push(
        `  ${key} ← 会话 ${l.by || '?'}（最近写入 ${fmt(l.renewed || l.since)}，第 ${l.fence ?? 1} 代）`,
      )
    }
  }

  // 异常留痕明细与逐条时间线在驾驶舱 hooks 页查看，此处不再重复输出
  console.log(out.join('\n'))
  process.exit(0)
} catch (err) {
  console.error(`guardian status 失败：${err?.message || err}`)
  process.exit(1)
}
