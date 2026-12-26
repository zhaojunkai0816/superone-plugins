#!/usr/bin/env node
// guardian.mjs —— guardian 失败循环哨兵引擎。
//
//   postok  (PostToolUse Bash 成功)   同命令签名成功 → 清该签名失败计数（修好了就清零）
//   failure (PostToolUseFailure Bash) 失败签名归一化 → 连败计数 ≥ GUARDIAN_LOOP_THRESHOLD → W 提醒
//                                     （签名归一化是启发式 → 只提醒不拦，known-bad-patterns 反模式九）
//   prompt  (UserPromptSubmit)        人介入 → 失败计数全清
//   session (SessionStart)            清理过期产物；source=compact 注入失败状态摘要
//
// 状态与日志落 <项目根>/.claude/logs/hook/（gitignore；GUARDIAN_LOG_DIR 可重定向；GUARDIAN_LOG=off 全关）。
// 红线：引擎自身任何异常静默 exit 0（失败静默）；命中规则的提醒/拦截是 hook 在正常工作。
// 用法：node guardian.mjs postok|failure|prompt|session（由 hooks 启动器调用）。
import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { tmpdir } from 'node:os'
import {
  acquireLock,
  clip,
  logError,
  logEvent,
  normalizeFailureSignature,
  readJsonAtomic,
  releaseLock,
  resolveLogDir,
  rootDirOf,
  sessionDirOf,
  writeJsonAtomic,
} from '../lib/hook-log.mjs'

const STATE_TTL_MS = 24 * 60 * 60 * 1000
const PRUNE_STATE_MS = 24 * 60 * 60 * 1000
const PRUNE_LOG_MS = 14 * 24 * 60 * 60 * 1000
const SIG_RING = 8 // 失败签名环形容量（超容淘汰最旧签名）

/** 读 stdin 全文 JSON（解析失败按空对象，静默放行）。 */
function readPayload() {
  try {
    return JSON.parse(readFileSync(0, 'utf8') || '{}')
  } catch {
    return {}
  }
}

const payload = readPayload()
const sid = String(payload.session_id || payload.sessionId || '').replace(/[^A-Za-z0-9-]/g, '')
const root = rootDirOf(payload)

/** project.local.yaml 机器私有配置（启动器已通过 nexusops-plugins env 注入；此处只读默认值兜底）。 */
function intEnv(name, fallback) {
  const n = Number.parseInt(String(process.env[name] || ''), 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}
const LOOP_THRESHOLD = intEnv('GUARDIAN_LOOP_THRESHOLD', 3)
/** 日志根（GUARDIAN_LOG_DIR 可重定向，测试与诊断用）。 */
function logDir() {
  return resolveLogDir(root)
}

/** 会话状态文件路径：sessions/<YYYYMMDDHHMMSS>/guardian-state.json；无 sid 返回 null（无键不守卫，静默放行）。 */
function stateFile() {
  if (!sid) return null
  return join(sessionDirOf(root, sid), 'guardian-state.json')
}

function loadState() {
  const file = stateFile()
  if (!file) return null
  let st = readJsonAtomic(file)
  if (!st) {
    // 旧布局兜底：迁移尚未跑到的会话先读 state/guardian-<sid>.json（session 模式会搬走）
    const legacy = readJsonAtomic(join(logDir(), 'state', `guardian-${sid}.json`))
    if (legacy) st = legacy
  }
  const updatedAt = st?.updated_at || st?.updatedAt || ''
  if (!updatedAt || Date.now() - Date.parse(updatedAt) > STATE_TTL_MS) {
    return { file, sigs: {} } // 超 TTL 视为新会话（隔天续跑不继承旧计数）
  }
  return {
    file,
    sigs: st.failure_signatures || st.sigs || {},
  }
}

function saveState(st) {
  if (!st?.file) return
  writeJsonAtomic(st.file, {
    updated_at: new Date().toISOString(),
    session_id: sid,
    failure_signatures: st.sigs,
  })
}

// ── 首因提示：常见失败模式 → 一行原因与下一步（只提示首次出现，重复交给连败哨兵）──
const ERROR_HINTS = [
  {
    re: /command not found|: not found\b/i,
    cause: '命令未找到',
    next: '检查 PATH 或安装对应工具',
  },
  {
    re: /permission denied|EACCES/i,
    cause: '权限不足',
    next: '检查文件权限或是否需要提升权限',
  },
  {
    re: /no such file or directory|ENOENT/i,
    cause: '路径不存在',
    next: '检查路径与当前工作目录',
  },
  {
    re: /cannot find module|module not found|modulenotfounderror|importerror/i,
    cause: '依赖缺失',
    next: '安装对应依赖后重试',
  },
  {
    re: /connection refused|ECONNREFUSED/i,
    cause: '连接被拒绝',
    next: '确认目标服务已启动、端口正确',
  },
  {
    re: /address already in use|EADDRINUSE/i,
    cause: '端口被占用',
    next: '换端口或停止占用该端口的进程',
  },
  { re: /timed out|timeout|ETIMEDOUT/i, cause: '执行超时', next: '检查网络/服务状态或调大超时' },
  { re: /no space left|ENOSPC/i, cause: '磁盘空间不足', next: '清理磁盘后重试' },
  { re: /out of memory|ENOMEM/i, cause: '内存不足', next: '降低并发或释放内存' },
  { re: /syntaxerror|parseerror/i, cause: '语法/解析错误', next: '检查最近改动的文件' },
]

/**
 * 按常见失败文本给出首因与下一步。
 * @param {string} text - 失败错误文本。
 * @returns {{cause: string, next: string}|null} 未命中模式返回 null。
 */
function classifyError(text) {
  for (const hint of ERROR_HINTS) {
    if (hint.re.test(text)) return { cause: hint.cause, next: hint.next }
  }
  return null
}

// ── 失败签名条目：cmd + err 双归一化键（cmd 相同的换皮重试折叠为同一条；err 变化视为新指纹）──────
function failureEntry(st, cmdSig, errSig, display) {
  const key = `${cmdSig}|${errSig}`
  const now = new Date().toISOString()
  let entry = st.sigs[key]
  if (!entry) {
    entry = {
      command_signature: cmdSig,
      error_signature: errSig,
      failure_count: 0,
      warned_count: 0,
      last_seen_at: now,
      display_text: display,
    }
    st.sigs[key] = entry
  }
  entry.failure_count += 1
  entry.last_seen_at = now
  entry.display_text = display // 只用于日志/提醒展示，不参与分组键
  // 环形淘汰：超过 SIG_RING 条时删最旧
  const keys = Object.keys(st.sigs)
  if (keys.length > SIG_RING) {
    keys.sort((a, b) =>
      String(st.sigs[a].last_seen_at).localeCompare(String(st.sigs[b].last_seen_at)),
    )
    for (const k of keys.slice(0, keys.length - SIG_RING)) delete st.sigs[k]
  }
  return entry
}

/** 输出 additionalContext（PostToolUseFailure / SessionStart(compact) 两边协议同形，exit 0 交付）。 */
function ctx(event, text) {
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } }),
  )
  process.exit(0)
}

// ── 事件校验与状态锁 ────────────────────────────────────────────────────────
// 每个 subcommand 只允许来自一个宿主事件：hooks.json 错配或事件改名时静默丢弃并留痕，
// 避免把一种生命周期当成另一种（例如 PostToolUse 误挂到 failure 子命令）。
const MODE_EVENTS = {
  failure: 'PostToolUseFailure',
  postok: 'PostToolUse',
  prompt: 'UserPromptSubmit',
  session: 'SessionStart',
}
// 需要读-改-写会话状态的 mode：进程存活期间持锁，退出时（含 process.exit）释放。
const STATE_LOCK_MODES = new Set(['failure', 'postok', 'prompt'])

let heldStateLock = null
function releaseStateLock() {
  if (!heldStateLock) return
  const { fd, lockPath } = heldStateLock
  heldStateLock = null
  releaseLock(fd, lockPath)
}
function acquireStateLock() {
  const file = stateFile()
  if (!file) return
  const lockPath = `${file}.lock`
  const fd = acquireLock(lockPath, 200)
  if (fd === null) return // 争用超时：照常执行（fail-open），另一个进程正在短临界区内
  heldStateLock = { fd, lockPath }
  process.once('exit', releaseStateLock)
}

// ── mode 分发 ────────────────────────────────────────────────────────────────
const mode = process.argv[2] || ''

try {
  const expectedEvent = MODE_EVENTS[mode]
  const inputEvent = String(payload.hook_event_name || '')
  if (expectedEvent && inputEvent && inputEvent !== expectedEvent) {
    logEvent(
      root,
      {
        plugin: 'guardian',
        hook: 'adapter',
        received_event: inputEvent,
        expected_event: expectedEvent,
        subcommand: mode,
        action: 'event-mismatch',
      },
      payload,
    )
    process.exit(0)
  }
  if (STATE_LOCK_MODES.has(mode)) acquireStateLock()

  if (mode === 'failure') {
    if (!sid || payload.is_interrupt) process.exit(0) // 用户中断不算失败
    const errText = String(payload.error || '')
    if (!errText.trim()) process.exit(0)
    const st = loadState()
    if (!st) process.exit(0)
    const commandRaw = String(payload.tool_input?.command || '')
    const commandKey = normalizeFailureSignature(commandRaw, 300)
    const errorKey = normalizeFailureSignature(errText, 300)
    const display = clip(`${clip(commandRaw, 300)} → ${clip(errText, 300)}`, 300)
    const entry = failureEntry(st, commandKey, errorKey, display)
    // 首因提示只在签名首次出现时给一次；重复交给连败哨兵
    const triage = entry.failure_count === 1 ? classifyError(errText) : null
    // 提醒节流：阈值命中一次、2× 阈值再提一次，单签名最多 2 次（先落盘再输出，ctx 内部会 exit）
    const shouldWarn =
      (entry.failure_count === LOOP_THRESHOLD || entry.failure_count === LOOP_THRESHOLD * 2) &&
      entry.warned_count < 2
    if (shouldWarn) entry.warned_count += 1
    logEvent(
      root,
      {
        plugin: 'guardian',
        hook: 'loop-sentinel',
        event: 'PostToolUseFailure',
        failure_command: clip(commandRaw, 300),
        failure_error: clip(errText, 300),
        failure_count: entry.failure_count,
        action: shouldWarn ? 'warn' : 'count',
      },
      payload,
    )
    if (triage) {
      logEvent(
        root,
        {
          plugin: 'guardian',
          hook: 'error-triage',
          event: 'PostToolUseFailure',
          failure_cause: triage.cause,
          failure_count: entry.failure_count,
          failure_command: clip(commandRaw, 300),
          failure_error: clip(errText, 300),
          action: 'triage',
        },
        payload,
      )
    }
    saveState(st)
    if (shouldWarn) {
      ctx(
        'PostToolUseFailure',
        `同一个操作已经连续失败 ${entry.failure_count} 次。\n` +
          `失败的调用：${clip(display, 160)}\n` +
          `先停下同向重试：用一两句写下「已验证什么 / 已排除什么」，再给出与上次不同的下一步具体动作；` +
          `若继续没有收益，把发现汇总交回用户。只停下不交接，等于把问题原样丢给下一个人。`,
      )
    }
    if (triage) {
      ctx('PostToolUseFailure', `失败原因提示：多半是「${triage.cause}」。下一步：${triage.next}。`)
    }
    process.exit(0)
  }

  if (mode === 'postok') {
    if (!sid) process.exit(0)
    const st = loadState()
    if (!st) process.exit(0)
    const commandKey = normalizeFailureSignature(payload.tool_input?.command || '', 300)
    let cleared = 0
    if (commandKey) {
      for (const [key, entry] of Object.entries(st.sigs)) {
        if (entry.command_signature === commandKey) {
          delete st.sigs[key]
          cleared += 1
        }
      }
    }
    if (cleared > 0) {
      logEvent(
        root,
        {
          plugin: 'guardian',
          hook: 'loop-sentinel',
          event: 'PostToolUse',
          cleared_signature_count: cleared,
          action: 'clear',
        },
        payload,
      )
    }
    if (cleared > 0) saveState(st)
    process.exit(0)
  }

  if (mode === 'prompt') {
    const st = loadState()
    if (!st) process.exit(0)
    const dirty = Object.keys(st.sigs).length > 0
    if (dirty) {
      logEvent(
        root,
        {
          plugin: 'guardian',
          hook: 'guardian',
          event: 'UserPromptSubmit',
          failure_signature_count: Object.keys(st.sigs).length,
          action: 'reset',
        },
        payload,
      )
      st.sigs = {}
    }
    if (dirty) saveState(st)
    process.exit(0)
  }

  if (mode === 'session') {
    // 旧布局一次性迁移：本会话守卫状态搬新位（读端另有兜底，搬迁只为清干净旧文件）
    try {
      const legacyDir = join(logDir(), 'state')
      const newState = stateFile()
      if (newState && sid) {
        const oldState = join(legacyDir, `guardian-${sid}.json`)
        if (!existsSync(newState) && existsSync(oldState)) {
          mkdirSync(dirname(newState), { recursive: true, mode: 0o700 })
          renameSync(oldState, newState)
        }
      }
    } catch {
      /* 迁移失败静默：读端兜底仍生效 */
    }
    // 清理：超 TTL 的旧状态目录残留、超保留期的轮转日志与会话流水（幂等，竞态由 try/catch 兜底）
    const dir = logDir()
    try {
      const legacyStateDir = join(dir, 'state')
      if (existsSync(legacyStateDir)) {
        for (const f of readdirSync(legacyStateDir)) {
          const p = join(legacyStateDir, f)
          if (Date.now() - statSync(p).mtimeMs > PRUNE_STATE_MS) rmSync(p, { force: true })
        }
        try {
          rmSync(legacyStateDir) // 已清空才移除（非空抛错走 catch，未过期文件下轮再清）
        } catch {
          /* 还有未过期旧文件：下次再试 */
        }
      }
      for (const name of ['guardian-hook-errors.jsonl.1', 'errors.jsonl.1']) {
        const p = join(dir, name)
        if (existsSync(p) && Date.now() - statSync(p).mtimeMs > PRUNE_LOG_MS) unlinkSync(p)
      }
      // 会话流水：删超保留期文件，清空后的会话目录一并移除（旧裸 sid 目录同样按 mtime 淘汰）
      const sessionsDir = join(dir, 'sessions')
      if (existsSync(sessionsDir)) {
        for (const sidDir of readdirSync(sessionsDir)) {
          const sd = join(sessionsDir, sidDir)
          try {
            if (!statSync(sd).isDirectory()) continue
            let keep = 0
            for (const f of readdirSync(sd)) {
              const fp = join(sd, f)
              if (Date.now() - statSync(fp).mtimeMs > PRUNE_LOG_MS) unlinkSync(fp)
              else keep += 1
            }
            if (keep === 0) rmSync(sd, { recursive: true, force: true })
          } catch {
            /* 单个会话目录失败不影响其余 */
          }
        }
      }
    } catch {
      /* 清理失败静默 */
    }
    // 压缩重注入：上下文压缩后把失败计数状态重新交给模型（hook 是压缩丢不掉的确定性记忆）
    const source = String(payload.source || '')
    const sessionParts = []
    if (source === 'compact') {
      const st = loadState()
      if (st) {
        const worst = Object.values(st.sigs).sort((a, b) => b.failure_count - a.failure_count)[0]
        if (worst) {
          sessionParts.push(
            `上下文压缩前保留的状态：同一操作最多失败 ${worst.failure_count} 次（${clip(worst.display_text || `${worst.command_signature} → ${worst.error_signature}`, 120)}）。`,
          )
        }
      }
    }
    if (sessionParts.length > 0) ctx('SessionStart', sessionParts.join('\n\n'))
    process.exit(0)
  }

  process.exit(0) // 未知 mode 静默放行
} catch (err) {
  logError(root, `guardian.mjs ${mode}`, err, payload)
  process.exit(0) // 引擎异常一律静默放行（失败静默红线）
}
