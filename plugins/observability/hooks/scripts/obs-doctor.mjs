#!/usr/bin/env node
// obs-doctor.mjs —— 观测依赖就绪探测（SessionStart）。
//
// 只查 `nexusops-observability` 是否可用：可用静默；缺失时每会话直注一次安装提示、
// 装好即静默，不落任何状态文件。任何异常静默 exit 0（失败静默红线）。
import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'

/**
 * 读 stdin 的 hook 载荷。
 * @returns 载荷对象；解析失败返回空对象。
 */
function readPayload() {
  try {
    return JSON.parse(readFileSync(0, 'utf8') || '{}')
  } catch {
    return {}
  }
}

/**
 * 观测总开关是否关闭。
 * @returns 关闭返回 true。
 */
function disabled() {
  const raw =
    process.env.CLAUDE_PLUGIN_OPTION_AINMM_OBS_ENABLED !== undefined &&
    process.env.CLAUDE_PLUGIN_OPTION_AINMM_OBS_ENABLED !== ''
      ? process.env.CLAUDE_PLUGIN_OPTION_AINMM_OBS_ENABLED
      : process.env.AINMM_OBS_ENABLED
  return raw !== undefined && raw !== '' && raw.toLowerCase() === 'false'
}

function main() {
  if (disabled()) return
  const payload = readPayload()
  const bin =
    String(process.env.NEXUSOPS_OBSERVABILITY_BIN || '').trim() || 'nexusops-observability'
  const probe = spawnSync(bin, ['--version'], {
    encoding: 'utf8',
    timeout: 2000,
    shell: process.platform === 'win32',
  })
  if (!probe.error && probe.status === 0) return
  process.stdout.write(
    `${JSON.stringify({
      hookSpecificOutput: {
        hookEventName: payload.hook_event_name || 'SessionStart',
        additionalContext:
          '观测数据暂不采集：缺少 nexusops-observability。安装后重启会话自动恢复：npm i -g @nexusops/plugins-observability（团队私有源）。',
      },
    })}\n`,
  )
}

try {
  main()
} catch {
  /* hook 红线：任何失败静默退出 */
}
process.exit(0)
