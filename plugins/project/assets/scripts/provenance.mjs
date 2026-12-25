#!/usr/bin/env node
// provenance.mjs —— 提交溯源：会话键检测与 Provenance-Session trailer 注入。
//
// 配置读 project.yaml 的 nexusops.rules.provenance（enabled / tool_env_map / tool_signature_map），
// 统一交 nexusops-plugins CLI 解析（`config nexusops.rules.provenance -f json`）。
// append 幂等注入工具署名与会话键（commit-msg 接线），detect 输出工具检测行（post-commit 接线）。
// 不写任何状态文件；CLI 不可用 / 配置缺失一律 fail-open 为关闭。
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'

const DEFAULT_TOOL_ENV_CHAIN = [
  ['claude-code', 'CLAUDE_CODE_SESSION_ID'],
  ['claude-code', 'CLAUDE_SESSION_ID'],
  ['cursor', 'CURSOR_TRACE_ID'],
]
const SESSION_LINE = /^provenance-session:/i
const TRAILER_LINE = /^[A-Za-z][A-Za-z0-9-]*:(\s|$)/
const CO_AUTHOR_LINE = /^co-authored-by:/i

/** 读 provenance 配置：交 CLI 解析项目配置；缺失 / 格式错 fail-open 为关闭。 */
function readSettings() {
  const bin = process.env.NEXUSOPS_RULES_BIN || 'nexusops-plugins'
  const result = spawnSync(bin, ['config', 'nexusops.rules.provenance', '--format', 'json'], {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 3000,
    shell: process.platform === 'win32',
  })
  if (result.status !== 0 || typeof result.stdout !== 'string' || result.stdout.trim() === '') {
    return { enabled: false, chain: DEFAULT_TOOL_ENV_CHAIN, signatures: {} }
  }
  let prov
  try {
    prov = JSON.parse(result.stdout)
  } catch {
    return { enabled: false, chain: DEFAULT_TOOL_ENV_CHAIN, signatures: {} }
  }
  if (prov === null || typeof prov !== 'object' || Array.isArray(prov)) {
    return { enabled: false, chain: DEFAULT_TOOL_ENV_CHAIN, signatures: {} }
  }
  const map = prov.tool_env_map
  const chain =
    map !== null && typeof map === 'object' && !Array.isArray(map)
      ? Object.entries(map).filter(([, value]) => typeof value === 'string')
      : DEFAULT_TOOL_ENV_CHAIN
  const signatureMap = prov.tool_signature_map
  const signatures =
    signatureMap !== null && typeof signatureMap === 'object' && !Array.isArray(signatureMap)
      ? Object.fromEntries(
          Object.entries(signatureMap).filter(
            ([, value]) => typeof value === 'string' && value.trim() !== '',
          ),
        )
      : {}
  return { enabled: prov.enabled === true, chain, signatures }
}

/** 按检测链取工具与会话。 */
function detect(chain) {
  for (const [tool, envVar] of chain) {
    const value = process.env[envVar]
    if (typeof value === 'string' && value.trim() !== '') {
      return { tool, sessionId: value.trim() }
    }
  }
  return { tool: 'human', sessionId: null }
}

/** 幂等注入单行 trailer：先按 isSame 移除同类行，再并进尾段 trailer 块。 */
function appendTrailer(content, line, isSame) {
  const eol = content.includes('\r\n') ? '\r\n' : '\n'
  const trailing = content.match(/(?:\r?\n)+$/)?.[0] ?? ''
  const body = content.slice(0, content.length - trailing.length)
  const lines = body === '' ? [] : body.split(/\r?\n/)
  const filtered = lines.filter((candidate) => !isSame(candidate))
  let end = filtered.length
  while (end > 0 && (filtered[end - 1] ?? '').trim() === '') end -= 1
  let start = end
  while (start > 0 && (filtered[start - 1] ?? '').trim() !== '') start -= 1
  const lastParagraph = filtered.slice(start, end)
  const joinTrailerBlock =
    start > 0 &&
    lastParagraph.length > 0 &&
    lastParagraph.every((candidate) => TRAILER_LINE.test(candidate))
  let outLines
  if (joinTrailerBlock) {
    outLines = [...filtered.slice(0, end), line]
  } else if (end === 0) {
    outLines = [line]
  } else {
    outLines = [...filtered.slice(0, end), '', line]
  }
  return outLines.join(eol) + (trailing === '' ? eol : trailing)
}

/** 幂等注入 Provenance-Session trailer。 */
function appendSessionTrailer(content, sessionId) {
  return appendTrailer(content, `Provenance-Session: ${sessionId}`, (line) =>
    SESSION_LINE.test(line),
  )
}

/**
 * 宿主未署名时按配置兜底注入工具署名。
 * 消息里已有任一 `Co-Authored-By` 即视为宿主已注入，不再追加；身份映射来自项目配置。
 * @param {string} content - 提交信息原文。
 * @param {string} tool - 检测到的工具标识。
 * @param {Record<string, string>} signatures - 工具 → 署名身份映射。
 * @returns {string} 注入后的提交信息。
 */
function appendAttribution(content, tool, signatures) {
  if (content.split(/\r?\n/).some((line) => CO_AUTHOR_LINE.test(line))) return content
  const identity = signatures[tool]
  if (typeof identity !== 'string' || identity.trim() === '') return content
  const line = `Co-Authored-By: ${identity.trim()}`
  return appendTrailer(
    content,
    line,
    (candidate) => candidate.trim().toLowerCase() === line.toLowerCase(),
  )
}

const argv = process.argv.slice(2)
const command = argv[0]
const settings = readSettings()

if (command === 'detect') {
  if (!settings.enabled) process.exit(0)
  const result = detect(settings.chain)
  if (argv.includes('--format') && argv[argv.indexOf('--format') + 1] === 'json') {
    process.stdout.write(`${JSON.stringify(result)}\n`)
  } else {
    const line =
      result.sessionId === null
        ? `tool=${result.tool}`
        : `tool=${result.tool} session_id=${result.sessionId}`
    process.stdout.write(`${line}\n`)
  }
  process.exit(0)
}

if (command === 'append') {
  const index = argv.indexOf('--message-file')
  const file = index >= 0 ? argv[index + 1] : undefined
  if (file === undefined) process.exit(0)
  const result = detect(settings.chain)
  if (result.sessionId === null) process.exit(0)
  try {
    let content = readFileSync(file, 'utf8')
    content = appendAttribution(content, result.tool, settings.signatures)
    if (settings.enabled) content = appendSessionTrailer(content, result.sessionId)
    writeFileSync(file, content)
  } catch {
    // 静默：commit-msg 不阻塞提交
  }
  process.exit(0)
}

process.exit(1)
