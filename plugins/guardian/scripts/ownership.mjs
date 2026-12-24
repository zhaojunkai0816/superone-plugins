// ownership.mjs —— 交付工作空间租约的共享状态（guardian；Node 零依赖）。
//
// 租约（lease）：`<日志根>/state/leases.json`，记录谁正在写某个交付/规格工作空间。
//   续租不换主人；过期接管时 fence 单调 +1，供旧会话的迟到写入识别执行权已转交。
//
// 本地文件状态（ADR D2 边界：单机、无队列、无常驻进程）。
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { acquireLock, releaseLock, writeJsonAtomic } from '../hooks/lib/hook-log.mjs'

const DEFAULT_LEASE_TTL_MS = 30 * 60 * 1000

/**
 * 由项目内相对路径推导工作空间租约键；不在交付工作空间内返回 null。
 * @param {string} rel - 项目内相对路径（正斜杠）。
 * @returns {string|null} `delivery:<id>` 或 null。
 */
export function workspaceKey(rel) {
  const p = String(rel || '').replaceAll('\\', '/')
  const m = /^\.claude\/delivery\/([^/]+)\//.exec(p)
  if (m) return `delivery:${m[1]}`
  return null
}

/** 租约存储文件路径（日志根顶层，命名按状态文件规范）。 */
function leasesFile(stateDir) {
  return join(stateDir, 'guardian-lease-state.json')
}

/**
 * 读全部租约。
 * @param {string} stateDir - 日志根目录。
 * @returns {Record<string, {by: string, since: string, renewed: string, fence: number}>} 租约表。
 */
export function readLeases(stateDir) {
  try {
    const data = JSON.parse(readFileSync(leasesFile(stateDir), 'utf8'))
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {}
  } catch {
    return {}
  }
}

function writeLeases(stateDir, leases) {
  try {
    mkdirSync(stateDir, { recursive: true })
    writeJsonAtomic(leasesFile(stateDir), leases)
  } catch {
    /* 租约写失败按无租约继续（fail-open；下一次写入重试） */
  }
}

function leaseExpired(lease, ttlMs, now) {
  const renewed = Date.parse(String(lease?.renewed || lease?.since || ''))
  return !Number.isFinite(renewed) || now - renewed > ttlMs
}

function withLeaseLock(stateDir, fn) {
  const lockPath = `${leasesFile(stateDir)}.lock`
  const fd = acquireLock(lockPath, 200)
  try {
    return fn()
  } finally {
    if (fd !== null) releaseLock(fd, lockPath)
  }
}

/**
 * 获取或续租工作空间租约；过期接管时 fence +1。
 * @param {string} stateDir - 日志根目录。
 * @param {string} key - `delivery:<id>`。
 * @param {{by: string, ttlMs?: number, now?: number}} opts - 持有会话与 TTL。
 * @returns {{result: 'acquired'|'renewed'|'takeover'|'conflict', lease: {by: string, since: string, renewed: string, fence: number}}} 租约结果。
 */
export function acquireLease(stateDir, key, opts) {
  const { by, ttlMs = DEFAULT_LEASE_TTL_MS } = opts || {}
  if (!by || !key) throw new Error('acquireLease 需要 by 与 key')
  const now = Number.isFinite(opts?.now) ? opts.now : Date.now()
  const iso = new Date(now).toISOString()
  return withLeaseLock(stateDir, () => {
    const leases = readLeases(stateDir)
    const cur = leases[key]
    if (!cur || leaseExpired(cur, ttlMs, now)) {
      const lease = {
        by,
        since: iso,
        renewed: iso,
        fence: Number.isFinite(cur?.fence) ? cur.fence + 1 : 1,
      }
      leases[key] = lease
      writeLeases(stateDir, leases)
      return { result: cur ? 'takeover' : 'acquired', lease }
    }
    if (cur.by === by) {
      const lease = { ...cur, renewed: iso }
      leases[key] = lease
      writeLeases(stateDir, leases)
      return { result: 'renewed', lease }
    }
    return { result: 'conflict', lease: cur }
  })
}

/**
 * 释放工作空间租约（手动出口）。
 * @param {string} stateDir - 日志根的 state 目录。
 * @param {string} key - `delivery:<id>`。
 * @returns {boolean} 确有租约被删除时 true。
 */
export function releaseLease(stateDir, key) {
  return withLeaseLock(stateDir, () => {
    const leases = readLeases(stateDir)
    if (!existsSync(leasesFile(stateDir)) || !(key in leases)) return false
    delete leases[key]
    writeLeases(stateDir, leases)
    return true
  })
}
