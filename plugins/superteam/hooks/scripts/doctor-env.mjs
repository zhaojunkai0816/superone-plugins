#!/usr/bin/env node
// doctor-env.mjs —— SessionStart 环境体检适配器。
//
// 确定性检查全在 `nexusops-insight doctor env`（git / node / CLI / Node 版本 / 机器私有载体 /
// .gitignore / 模板 / mcp 示例）；本文件只做协议互译：调 CLI 取 JSON，把 status=missing 的项
// 映射成一行 additionalContext。CLI 缺失同样每会话直注提示、修好即静默，不落任何状态文件；
// 超时 / 输出不可解析 / 任何异常一律静默 exit 0（失败静默红线，不阻塞会话启动）；
// AINMM_DOCTOR_ENV_ENABLED=0 由 shell 侧关闭。
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

/** 摘要最多展示的缺失项条数（超出折叠为总数）。 */
const MAX_ITEMS = 5

/**
 * 读 stdin 的 hook 载荷。
 * @returns {Record<string, unknown>} 载荷对象；解析失败返回空对象。
 */
function readPayload() {
  try {
    return JSON.parse(readFileSync(0, 'utf8') || '{}')
  } catch {
    return {}
  }
}

/**
 * 解析项目根：stdin payload.cwd 优先，其次宿主环境变量与进程 cwd。
 * @param {Record<string, unknown>} payload hook 载荷。
 * @returns {string} 项目根路径。
 */
function rootOf(payload) {
  return String(payload.cwd || '').trim() || process.env.CLAUDE_PROJECT_DIR || process.cwd()
}

/**
 * 调 `nexusops-insight doctor env --format json` 取检查清单。
 * @param {string} root 项目根路径。
 * @returns {Array<Record<string, unknown>> | undefined} 检查项数组；不可用返回 undefined。
 */
function runDoctor(root) {
  const bin = String(process.env.NEXUSOPS_INSIGHT_BIN || '').trim() || 'nexusops-insight'
  const result = spawnSync(bin, ['doctor', 'env', '--format', 'json'], {
    cwd: root,
    encoding: 'utf8',
    timeout: 5000,
    shell: process.platform === 'win32',
  })
  if (result.error || typeof result.stdout !== 'string' || result.stdout.trim() === '') {
    return undefined
  }
  try {
    const parsed = JSON.parse(result.stdout)
    return Array.isArray(parsed?.checks) ? parsed.checks : undefined
  } catch {
    return undefined
  }
}

/**
 * 输出 SessionStart additionalContext。
 * @param {string} context 注入文本。
 */
function emit(context) {
  process.stdout.write(
    `${JSON.stringify({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: context } })}\n`,
  )
}

function main() {
  const disabled = ['0', 'false'].includes(
    String(process.env.AINMM_DOCTOR_ENV_ENABLED ?? '1')
      .trim()
      .toLowerCase(),
  )
  if (disabled) {
    return
  }
  const payload = readPayload()
  const root = rootOf(payload)
  const checks = runDoctor(root)
  if (checks === undefined) {
    emit('环境体检未执行：nexusops-insight 不可用。安装团队 CLI 后重开会话。')
    return
  }
  const missing = checks.filter((check) => check && check.status === 'missing')
  if (missing.length === 0) {
    return
  }
  const detail = missing
    .slice(0, MAX_ITEMS)
    .map((check) => String(check.message || ''))
    .filter((message) => message !== '')
    .join('；')
  const suffix = missing.length > MAX_ITEMS ? `…共 ${missing.length} 项` : ''
  emit(
    `本机存在 ${missing.length} 个环境问题：${detail}${suffix}。运行 /project-workspace 或 nexusops-insight doctor env 查看安装项。`,
  )
}

try {
  main()
} catch {
  /* hook 红线：任何失败静默退出 */
}
process.exit(0)
