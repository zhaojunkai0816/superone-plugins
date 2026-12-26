#!/usr/bin/env node
// obs-capture.mjs —— observability → superone-daemon 唯一采集入口（settings hook 与 mod 共用）。
//
// 两种调用形态：
//   1. hook 模式（无参数）：读 stdin 的 Claude Code hook 载荷，按事件类型写 daemon：
//        SessionStart → session.start + event(session-start)；SessionEnd → session.end + event(session-end)
//        UserPromptSubmit → event(prompt) + detail(prompt)；
//        PreToolUse → event(skill|agent)；PostToolUse → event(edit-post|bash-post|skill-read|tool-post) + detail(tool-post)；
//        Stop → event(stop)；PreCompact → event(compact)。
//   2. mod 模式（--append <etype> <sid> <cwd> <parts...>）：register.ts 进程内补采的转发入口：
//        skill-prompt / agent-spawn / agent-offer → event；turn → turn.record；
//        task-start / task-end → task.start / task.end。
// 数据唯一落点是 superone-daemon 的 SQLite；daemon 不可用 / 超时 / 参数非法时写 stderr 并 exit 1，
// 不写文件台账、不静默降级。
import { createConnection } from 'node:net'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir, hostname } from 'node:os'
import { join } from 'node:path'

/** superone-daemon 协议版本（与 internal/ipc.ProtocolVersion 对齐）。 */
const PROTOCOL_VERSION = 1

/** 单次 RPC 等待上限（ms）。 */
const RPC_TIMEOUT_MS = 1000

/** 摘要/明细文本截断长度。 */
const SUMMARY_CLIP = 160
const DETAIL_RESPONSE_CLIP = 2000

/** 合成 prompt 模式（与旧台账口径一致，不参与真实用户输入统计）。 */
const SYNTHETIC_PROMPT_PATTERNS = [
  /^<task-notification[\s>]/,
  /^<local-command-(stdout|stderr)>/,
  /^<command-(name|message|args)>/,
  /^Caveat:/,
]

/** 编辑类工具名。 */
const EDIT_TOOLS = ['Edit', 'Write', 'NotebookEdit', 'MultiEdit']

/**
 * 读布尔开关：CLAUDE_PLUGIN_OPTION_<NAME> 优先，其次同名环境变量。
 * @param name 开关名。
 * @param fallback 未设置时的缺省值。
 * @returns 开关值。
 */
function flag(name, fallback) {
  const raw = process.env[`CLAUDE_PLUGIN_OPTION_${name}`] || process.env[name]
  if (raw === undefined || raw === '') return fallback
  return raw.toLowerCase() !== 'false' && raw !== '0'
}

/**
 * 解析 daemon socket 路径：SUPERONE_SOCKET > SUPERONE_HOME/daemon.sock > 默认路径。
 * @returns socket 路径。
 */
function socketPath() {
  const explicit = String(process.env.SUPERONE_SOCKET || '').trim()
  if (explicit !== '') return explicit
  const homeOverride = String(process.env.SUPERONE_HOME || '').trim()
  const home = homeOverride !== '' ? homeOverride : join(homedir(), '.nexusops', 'superone')
  return join(home, 'daemon.sock')
}

/**
 * 压平空白并截断文本。
 * @param value 原值。
 * @param max 最大长度。
 * @returns 处理后的文本。
 */
function clip(value, max = SUMMARY_CLIP) {
  const text = String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > max ? `${text.slice(0, max)}…` : text
}

/**
 * 取短 git head；失败返回 '-'。
 * @param cwd 工作目录。
 * @returns 短 sha 或 '-'。
 */
function gitHead(cwd) {
  if (cwd === '') return '-'
  try {
    return (
      execFileSync('git', ['-C', cwd, 'rev-parse', '--short', 'HEAD'], {
        encoding: 'utf8',
        timeout: 1500,
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim() || '-'
    )
  } catch {
    return '-'
  }
}

/**
 * 发一条 JSON-lines RPC；daemon 返回 ok=false 或连接失败时抛错。
 * @param path socket 路径。
 * @param method RPC 方法名。
 * @param params 参数对象。
 * @returns RPC 的 result。
 */
function callDaemon(path, method, params) {
  const request = JSON.stringify({
    protocol: PROTOCOL_VERSION,
    id: `obs-${process.pid}-${Date.now()}`,
    method,
    params,
  })
  return new Promise((resolve, reject) => {
    let settled = false
    const fail = (message) => {
      if (settled) return
      settled = true
      reject(new Error(message))
    }
    let socket
    try {
      socket = createConnection(path)
    } catch (error) {
      fail(`连接 daemon socket ${path} 失败：${error.message}`)
      return
    }
    socket.setTimeout(RPC_TIMEOUT_MS, () => {
      socket.destroy()
      fail(`daemon 响应超时（${RPC_TIMEOUT_MS}ms）`)
    })
    socket.setEncoding('utf8')
    socket.on('connect', () => socket.write(`${request}\n`))
    socket.on('data', (chunk) => {
      const newline = chunk.indexOf('\n')
      if (newline < 0) return
      const line = chunk.slice(0, newline)
      let response
      try {
        response = JSON.parse(line)
      } catch {
        fail(`daemon 响应不是合法 JSON：${line}`)
        socket.end()
        return
      }
      if (response.ok === true) {
        settled = true
        socket.end()
        resolve(response.result)
        return
      }
      const code = response.error?.code ?? 'daemon_error'
      const message = response.error?.message ?? 'daemon 返回错误'
      fail(`${code}: ${message}`)
      socket.end()
    })
    socket.on('error', (error) => fail(`连接 daemon socket ${path} 失败：${error.message}`))
    socket.on('close', () => fail('daemon 连接已关闭，未收到响应'))
  })
}

/**
 * PostToolUse 失败标记：tool_response 里 is_error/isError/error/interrupted 取真值。
 * @param data hook 载荷。
 * @returns '1' / '0' / '-'。
 */
function toolErr(data) {
  const tr = data.tool_response
  if (typeof tr !== 'object' || tr === null || Array.isArray(tr)) return '-'
  const keys = ['is_error', 'isError', 'error', 'interrupted']
  for (const key of keys) {
    if (tr[key]) return '1'
  }
  return keys.some((key) => key in tr) ? '0' : '-'
}

/**
 * 判断是否为合成 prompt。
 * @param prompt 用户输入。
 * @returns 合成返回 true。
 */
function isSyntheticPrompt(prompt) {
  const text = String(prompt ?? '').trimStart()
  return SYNTHETIC_PROMPT_PATTERNS.some((pattern) => pattern.test(text))
}

/**
 * 从 skills 路径里取 skill 目录名。
 * @param path 文件路径。
 * @returns skill 名；非 skills 路径返回 undefined。
 */
function skillFromPath(path) {
  const normalized = String(path ?? '').replace(/\\/g, '/')
  const marker = '/skills/'
  const index = normalized.indexOf(marker)
  if (index < 0) return undefined
  return normalized.slice(index + marker.length).split('/')[0] || undefined
}

/**
 * 组装 event.record 的公共参数。
 * @param sid 会话 id。
 * @param cwd 工作目录。
 * @param hook 触发 hook 或 'mod'。
 * @param event 观测事件类型。
 * @param summary 摘要。
 * @param payload 载荷对象。
 * @returns event.record 参数。
 */
function eventParams(sid, cwd, hook, event, summary, payload) {
  return {
    cwd,
    session_id: sid,
    source: 'observability',
    plugin: 'observability',
    hook,
    event,
    action: 'capture',
    summary,
    payload: JSON.stringify(payload),
  }
}

/**
 * 构造 hook 模式下的 RPC 调用序列。
 * @param data hook 载荷。
 * @returns `{method, params}` 列表；不采集的事件返回空数组。
 */
export function hookCalls(data) {
  const sid = String(data.session_id || data.sessionId || '')
  const cwd = String(data.cwd || '')
  const eventName = String(data.hook_event_name || '')
  const full = flag('AINMM_OBS_FULL', true)
  switch (eventName) {
    case 'SessionStart': {
      const host = hostname().split('.')[0] ?? '-'
      const head = gitHead(cwd)
      return [
        { method: 'session.start', params: { cwd, session_id: sid, hook_event_name: eventName } },
        {
          method: 'event.record',
          params: eventParams(sid, cwd, eventName, 'session-start', String(data.source ?? ''), {
            source: String(data.source ?? ''),
            host,
            git_head: head,
          }),
        },
      ]
    }
    case 'SessionEnd': {
      const head = gitHead(cwd)
      return [
        { method: 'session.end', params: { session_id: sid } },
        {
          method: 'event.record',
          params: eventParams(sid, cwd, eventName, 'session-end', String(data.reason ?? ''), {
            reason: String(data.reason ?? ''),
            git_head: head,
          }),
        },
      ]
    }
    case 'UserPromptSubmit': {
      const prompt = String(data.prompt ?? '')
      const synthetic = isSyntheticPrompt(prompt)
      const digest = createHash('sha256').update(prompt, 'utf8').digest('hex').slice(0, 16)
      const calls = [
        {
          method: 'event.record',
          params: eventParams(sid, cwd, eventName, 'prompt', synthetic ? 'synthetic' : '', {
            synthetic,
            prompt_sha256: digest,
            length: prompt.length,
          }),
        },
      ]
      if (full) {
        calls.push({
          method: 'detail.record',
          params: {
            cwd,
            session_id: sid,
            kind: 'prompt',
            payload: JSON.stringify({ prompt, length: prompt.length, synthetic }),
          },
        })
      }
      return calls
    }
    case 'PreToolUse': {
      const tool = String(data.tool_name ?? '')
      const input = data.tool_input ?? {}
      if (tool === 'Skill') {
        const name = String(input.skill ?? '')
        return [
          {
            method: 'event.record',
            params: eventParams(sid, cwd, eventName, 'skill', name, { skill_name: name }),
          },
        ]
      }
      if (tool === 'Agent' || tool === 'Task') {
        const name = String(input.subagent_type ?? '')
        return [
          {
            method: 'event.record',
            params: eventParams(sid, cwd, eventName, 'agent', name, { agent_name: name }),
          },
        ]
      }
      return []
    }
    case 'PostToolUse':
      return postToolCalls(data, sid, cwd, full)
    case 'Stop':
      return [
        {
          method: 'event.record',
          params: eventParams(sid, cwd, eventName, 'stop', '', { git_head: gitHead(cwd) }),
        },
      ]
    case 'PreCompact':
      return [
        {
          method: 'event.record',
          params: eventParams(sid, cwd, eventName, 'compact', String(data.trigger ?? ''), {
            trigger: String(data.trigger ?? ''),
          }),
        },
      ]
    case 'InstructionsLoaded': {
      const globs = Array.isArray(data.globs) ? data.globs.join(',') : String(data.globs ?? '')
      return [
        {
          method: 'event.record',
          params: eventParams(
            sid,
            cwd,
            eventName,
            'instructions-loaded',
            String(data.file_path ?? ''),
            {
              file_path: String(data.file_path ?? ''),
              load_reason: String(data.load_reason ?? ''),
              globs: globs === '' ? '-' : globs,
              trigger_file_path: String(data.trigger_file_path ?? '') || '-',
            },
          ),
        },
      ]
    }
    default:
      return []
  }
}

/**
 * 构造 PostToolUse 的 RPC 调用（按工具类型归一化观测事件 + 明细）。
 * @param data hook 载荷。
 * @param sid 会话 id。
 * @param cwd 工作目录。
 * @param full 是否写明细。
 * @returns `{method, params}` 列表。
 */
function postToolCalls(data, sid, cwd, full) {
  const tool = String(data.tool_name ?? '')
  const input = data.tool_input ?? {}
  const error = toolErr(data)
  const calls = []
  if (tool === 'Read' && !flag('AINMM_OBS_TRACK_READS', true)) return calls
  if (EDIT_TOOLS.includes(tool)) {
    const file = String(input.file_path ?? input.notebook_path ?? '')
    calls.push({
      method: 'event.record',
      params: eventParams(sid, cwd, 'PostToolUse', 'edit-post', clip(file), {
        tool_name: tool,
        file_path: file,
        error,
      }),
    })
  } else if (tool === 'Bash') {
    const command = clip(input.command, 160)
    calls.push({
      method: 'event.record',
      params: eventParams(sid, cwd, 'PostToolUse', 'bash-post', command, { error, command }),
    })
  } else if (tool === 'Read' && skillFromPath(input.file_path) !== undefined) {
    const name = skillFromPath(input.file_path)
    calls.push({
      method: 'event.record',
      params: eventParams(sid, cwd, 'PostToolUse', 'skill-read', name, { skill_name: name }),
    })
  } else {
    calls.push({
      method: 'event.record',
      params: eventParams(sid, cwd, 'PostToolUse', 'tool-post', tool, { tool_name: tool, error }),
    })
  }
  if (full) {
    calls.push({
      method: 'detail.record',
      params: {
        cwd,
        session_id: sid,
        kind: 'tool-post',
        payload: JSON.stringify({
          tool_name: tool,
          tool_input: clip(JSON.stringify(input ?? {}), DETAIL_RESPONSE_CLIP),
          tool_response: clip(JSON.stringify(data.tool_response ?? ''), DETAIL_RESPONSE_CLIP),
          error,
        }),
      },
    })
  }
  return calls
}

/**
 * 解析 `key=value` 形式的参数列表。
 * @param parts 参数项。
 * @returns 键值对象。
 */
function parseParts(parts) {
  const out = {}
  for (const part of parts) {
    const index = String(part).indexOf('=')
    if (index <= 0) continue
    out[part.slice(0, index)] = part.slice(index + 1)
  }
  return out
}

/**
 * 解析可空整型参数。
 * @param value 字符串值。
 * @returns 合法整型返回 number，否则 undefined。
 */
function optionalInt(value) {
  if (value === undefined || value === '') return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.trunc(parsed) : undefined
}

/**
 * 构造 mod 模式（--append）下的 RPC 调用序列。
 * @param etype 事件类型（skill-prompt / agent-spawn / agent-offer / turn / task-start / task-end）。
 * @param sid 会话 id。
 * @param cwd 工作目录。
 * @param parts 载荷项。
 * @returns `{method, params}` 列表。
 */
export function modCalls(etype, sid, cwd, parts) {
  const kv = parseParts(parts)
  switch (etype) {
    case 'skill-prompt': {
      const skill = String(parts[0] ?? '')
      return [
        {
          method: 'event.record',
          params: eventParams(sid, cwd, 'mod', 'skill-prompt', skill, {
            skill_name: skill,
            src: kv.src ?? '-',
            plugin: kv.plugin ?? '-',
          }),
        },
      ]
    }
    case 'agent-spawn': {
      const agent = String(parts[0] ?? '')
      return [
        {
          method: 'event.record',
          params: eventParams(sid, cwd, 'mod', 'agent-spawn', agent, {
            agent_name: agent,
            model: kv.model ?? '-',
          }),
        },
      ]
    }
    case 'agent-offer': {
      const agent = String(parts[0] ?? '')
      return [
        {
          method: 'event.record',
          params: eventParams(sid, cwd, 'mod', 'agent-offer', agent, {
            agent_name: agent,
            src: kv.src ?? '-',
          }),
        },
      ]
    }
    case 'turn': {
      return [
        {
          method: 'turn.record',
          params: {
            cwd,
            session_id: sid,
            dur_ms: optionalInt(kv.dur),
            tokens_in: optionalInt(kv.in) ?? 0,
            tokens_out: optionalInt(kv.out) ?? 0,
            cache_read: optionalInt(kv.cache_r) ?? 0,
            cache_write: optionalInt(kv.cache_w) ?? 0,
            ctx: optionalInt(kv.ctx),
            model: kv.model ?? '',
            agent: kv.agent ?? '',
            task_id: kv.task ?? '',
          },
        },
      ]
    }
    case 'task-start': {
      return [
        {
          method: 'task.start',
          params: {
            cwd,
            task_id: kv.task ?? '',
            session_id: kv.sid_full || sid,
            desc: kv.desc ?? '',
            src: kv.src ?? '',
          },
        },
      ]
    }
    case 'task-end': {
      return [{ method: 'task.end', params: { cwd, task_id: kv.task ?? '' } }]
    }
    default:
      return []
  }
}

/**
 * 读 stdin 的 hook 载荷。
 * @returns 载荷对象；解析失败返回空对象。
 */
function readPayload() {
  try {
    const parsed = JSON.parse(readFileSync(0, 'utf8') || '{}')
    return typeof parsed === 'object' && parsed !== null ? parsed : {}
  } catch {
    return {}
  }
}

/**
 * 依次执行 RPC 调用；任一失败抛错。
 * @param calls `{method, params}` 列表。
 * @returns 完成的 Promise。
 */
async function execute(calls) {
  const path = socketPath()
  for (const call of calls) {
    await callDaemon(path, call.method, call.params)
  }
}

async function main() {
  if (!flag('AINMM_OBS_ENABLED', true)) return
  const argv = process.argv.slice(2)
  let calls
  if (argv[0] === '--append') {
    const [, etype, sid, cwd, ...parts] = argv
    calls = modCalls(String(etype ?? ''), String(sid ?? ''), String(cwd ?? ''), parts)
  } else {
    calls = hookCalls(readPayload())
  }
  if (calls.length === 0) return
  await execute(calls)
}

main().catch((error) => {
  process.stderr.write(
    `✗ observability 写 daemon 失败：${error instanceof Error ? error.message : String(error)}\n`,
  )
  process.exitCode = 1
})
