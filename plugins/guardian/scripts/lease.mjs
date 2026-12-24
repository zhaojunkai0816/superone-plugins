#!/usr/bin/env node
// lease.mjs —— 交付工作空间租约查看与释放（guardian；用户手动调用，不挂在 hook 事件上）。
//
// 子命令：
//   status            列租约：键、持有会话、最近写入、fence、是否过期
//   release <key>     释放租约（delivery:<id>）
// 退出码：0 成功；2 参数不对或键不存在；1 意外异常。
// 配置（nexusops.env，启动器已注入）：GUARDIAN_LEASE_TTL（分钟，默认 30）。
import { join } from 'node:path'
import { readLeases, releaseLease } from './ownership.mjs'

const root = process.env.CLAUDE_PROJECT_DIR || process.cwd()
const override = String(process.env.GUARDIAN_LOG_DIR || '').trim()
const stateDir = override || join(root, '.claude', 'logs', 'hook')
const ttlMin = Number.parseInt(String(process.env.GUARDIAN_LEASE_TTL || ''), 10) || 30
const ttlMs = ttlMin * 60 * 1000

/** ISO 时间转 `YYYY-MM-DD HH:mm`（不依赖 locale）。 */
function fmt(iso) {
  const s = String(iso || '')
  return /^\d{4}-\d{2}-\d{2}T/.test(s) ? `${s.slice(0, 10)} ${s.slice(11, 16)}` : s || '未知'
}

function cmdStatus() {
  const leases = readLeases(stateDir)
  const keys = Object.keys(leases).sort()
  if (keys.length === 0) {
    process.stdout.write('当前没有工作空间租约\n')
    return 0
  }
  for (const key of keys) {
    const l = leases[key] || {}
    const renewed = Date.parse(String(l.renewed || l.since || ''))
    const expired = !Number.isFinite(renewed) || Date.now() - renewed > ttlMs
    process.stdout.write(
      `${key}\t${l.by || '?'}\t最近写入 ${fmt(l.renewed || l.since)}\tfence=${l.fence ?? 1}\t${expired ? `已过期（>${ttlMin} 分钟），可接管` : '有效'}\n`,
    )
  }
  return 0
}

function cmdRelease(key) {
  if (!/^delivery:[^/\\]+$/.test(String(key || ''))) {
    process.stderr.write('lease: 键须为 delivery:<id>\n')
    return 2
  }
  const removed = releaseLease(stateDir, key)
  process.stdout.write(removed ? `租约已释放：${key}\n` : `没有这个租约：${key}\n`)
  return removed ? 0 : 2
}

const [cmd, target] = process.argv.slice(2)
try {
  let code
  if (cmd === 'status') code = cmdStatus()
  else if (cmd === 'release') code = target ? cmdRelease(target) : 2
  else {
    process.stderr.write('用法：lease.sh status | release <delivery:<id>>\n')
    code = 2
  }
  process.exit(code)
} catch (err) {
  process.stderr.write(`lease: ${err?.message || err}\n`)
  process.exit(1)
}
