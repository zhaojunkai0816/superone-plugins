#!/usr/bin/env node
// obs-bridge.mjs —— mod 进程内采集到 CLI 的转发桥（Claude Code 专用路径）。
//
// mod 无 process 全局、无法自行解析 PATH 上的命令别名；本桥由 mod 以 node 拉起，
// 负责解析 nexusops-observability 并以 shell 模式跨平台引用（Windows 的 .cmd shim 需 shell）。
// 参数与 stdin 原样转交；CLI 缺失 / 任何失败静默 exit 0（失败静默红线）。
import { spawnSync } from 'node:child_process'

/** 单条台账 append 的进程超时（ms）：CLI 只做一次写，给足冷启动余量。 */
const TIMEOUT_MS = 10_000

/**
 * 解析 CLI 可执行文件。
 * @returns 可执行文件路径或命令名。
 */
function obsBin() {
  const explicit = String(process.env.NEXUSOPS_OBSERVABILITY_BIN || '').trim()
  return explicit === '' ? 'nexusops-observability' : explicit
}

function main() {
  try {
    spawnSync(obsBin(), process.argv.slice(2), {
      stdio: 'inherit',
      timeout: TIMEOUT_MS,
      shell: process.platform === 'win32',
    })
  } catch {
    /* 静默红线：转发失败不阻塞事件链 */
  }
}

main()
process.exit(0)
