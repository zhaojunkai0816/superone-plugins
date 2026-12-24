#!/usr/bin/env node
// guardian.mjs —— guardian 过程守卫引擎。
//
// 哨兵与写前门禁 + 会话状态管理，判定只做确定性计数，语义判断归模型（W 提醒给信号不替模型决策）：
//   prewrite (PreToolUse Edit|Write)   写前检查：主工作区写门——项目显式设 GUARDIAN_MAIN_CHECKOUT_MODE=deny 时，
//                                     主检出写项目内文件直接拦，指路先派生 worktree（默认 off；gitignore 路径与 linked worktree 放行）；
//                                     非 git 项目回落并发改动硬门（其他会话窗口内写过文件 → deny 逼转 worktree）；
//                                     交付/规格工作空间先过租约闸门（他人持有 → 提醒或 deny，过期接管 fence+1）；
//                                     同时记会话文件改动记录与跨会话改动流（并发检测数据源）、交接文件落盘留痕
//   postok  (PostToolUse Bash 成功)   同命令签名成功 → 清该签名失败计数（修好了就清零）
//   failure (PostToolUseFailure Bash) 失败签名归一化 → 连败计数 ≥ GUARDIAN_LOOP_THRESHOLD → W 提醒
//                                     （签名归一化是启发式 → 只提醒不拦，known-bad-patterns 反模式九）
//   prompt  (UserPromptSubmit)        人介入 → 失败计数全清 + 并发会话知情确认（并发门 deny 的重新授权出口）；记录最后指令
//   session (SessionStart)            source=compact 注入状态摘要；startup/resume 注入上次会话接续摘要；清理过期产物；
//                                     发现 status=active 交接文件 → 注入接手指路（多条 active 列出异常提示；
//                                     blocked 只给一行只读提示；留痕 handoff-resume）
//   context (Stop)                    上下文水位：写跨会话接续摘要 + 读 transcript 末条 usage 算占用，
//                                     60%（GUARDIAN_CONTEXT_WARN）软提示、70%（GUARDIAN_CONTEXT_HANDOFF）硬门——
//                                     无 active 交接则每轮注入「先交接再停」（放行：有 active 交接或 stop_hook_active），
//                                     防死循环兜底为官方续跑上限；
//                                     窗口分母 = min(显式窗口或模型映射/别名推断, CLAUDE_CODE_AUTO_COMPACT_WINDOW)，
//                                     与官方实际压缩线对齐
//   precompact (PreCompact, auto)     压缩兜底：trigger=auto 且无 active 交接 → decision:block 拦一次让对话先写交接
//                                     （同压缩窗口只拦一代；手动 /compact 不拦）
//   subguard (PreToolUse 子代理工具)  子代理上下文水位：载荷带 agent_id 时读该子代理 transcript 尾 usage 算水位，
//                                     60% 注入收敛提醒、70% 注入强制收敛、85%（或已自动压缩）拒绝扩展类工具、
//                                     放行 Write/Edit 类（可落检查点）；主会话无 agent_id 在启动器层快退
//   subagent (SubagentStop)           子代理收尾兜底：agent_type 非空且有 usage 时按同一口径算水位，
//                                     70%（或已自动压缩）且非 stop_hook_active → decision:block 一次，
//                                     要求把最终答复整理成「结论 / 证据 / 未完成项 / 下一步」；再次停止放行
//                                     子代理不写交接文件、不拉起后继会话，重派由父会话决定。
//
// 状态与日志落 <项目根>/.claude/logs/hook/（gitignore；GUARDIAN_LOG_DIR 可重定向；GUARDIAN_LOG=off 全关）。
// 红线：引擎自身任何异常静默 exit 0（失败静默）；命中规则的提醒/拦截是 hook 在正常工作。
// 用法：node guardian.mjs prewrite|postok|failure|prompt|session|context|precompact|end|subguard|subagent（由 hooks 启动器调用）。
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
import { acquireLease, workspaceKey } from '../../scripts/ownership.mjs'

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
const CONTEXT_MODE = (() => {
  const m = String(process.env.GUARDIAN_CONTEXT_MODE || 'handoff')
    .trim()
    .toLowerCase()
  return m === 'off' || m === 'warn' ? m : 'handoff'
})()
const CONTEXT_WARN = intEnv('GUARDIAN_CONTEXT_WARN', 60)
const CONTEXT_HANDOFF = intEnv('GUARDIAN_CONTEXT_HANDOFF', 70)
const CONTEXT_CRITICAL = intEnv('GUARDIAN_CONTEXT_CRITICAL', 85)
const SUBAGENT_STATE_MAX = 50
// 工作空间租约：他人持有时 remind（默认，放行 + 提醒）/ deny / off；TTL 内持有人续租。
const LEASE_TTL_MS = intEnv('GUARDIAN_LEASE_TTL', 30) * 60 * 1000
const LEASE_MODE = (() => {
  const m = String(process.env.GUARDIAN_LEASE_MODE || 'remind')
    .trim()
    .toLowerCase()
  return m === 'deny' || m === 'off' ? m : 'remind'
})()
// 并发改动硬门：其他会话窗口内有活动（hook 留痕或文件改动流）时拦写入，逼转独立 worktree；
// deny（默认，拦到转 worktree 或用户回消息确认）/ remind（只提醒）/ off。
// 窗口取宽松值即可：误报的代价只是白开一棵 worktree，漏检才是害（GUARDIAN_ACTIVE_MIN）。
const CONCURRENT_WINDOW_MS = intEnv('GUARDIAN_ACTIVE_MIN', 10) * 60 * 1000
const CONCURRENCY_MODE = (() => {
  const m = String(process.env.GUARDIAN_CONCURRENCY_MODE || 'deny')
    .trim()
    .toLowerCase()
  return m === 'remind' || m === 'off' ? m : 'deny'
})()
// 主工作区写门：主检出是集成检出，不承载写操作，写项目内文件前先派生 worktree。
// 默认 off——全局安装的 guardian 不替其他项目做「主工作区不可写」的决策；项目在
// nexusops.env 里显式设 GUARDIAN_MAIN_CHECKOUT_MODE=deny 才拦。off / deny。
// gitignore 覆盖的协作产物（.claude/logs、.claude/todo 等）不触发；linked worktree 内放行。
const MAIN_CHECKOUT_MODE = (() => {
  const m = String(process.env.GUARDIAN_MAIN_CHECKOUT_MODE || 'off')
    .trim()
    .toLowerCase()
  return m === 'deny' ? m : 'off'
})()
// PreCompact 溢出让路线：上次已知水位 ≥ 此值的自动压缩视为溢出恢复型，直接放行（拦了会白丢一轮请求）
const OVERFLOW_RELEASE_PCT = 95
const CONTEXT_WINDOW_CFG =
  intEnv('GUARDIAN_CONTEXT_WINDOW', 0) || intEnv('CLAUDE_CODE_MAX_CONTEXT_TOKENS', 0)
const AUTO_COMPACT_WINDOW = intEnv('CLAUDE_CODE_AUTO_COMPACT_WINDOW', 0)
// 代理网关会把 transcript 里的 message.model 改写成上游别名（如 deepseek-v4.1-flash），
// Claude 侧的 [1M] 标记丢失：按下面的内置窗口表 / 项目映射 / 别名环境变量兜底。
// 内置表按模型名子串匹配（大小写不敏感、最长键优先）；新模型或别名直接加一行，
// 拿不准的不要猜——留给项目映射、别名推断与 1M 默认（宁可晚触发，不误触发）。
const MODEL_WINDOW_TABLE = [
  ['deepseek-v4.1-flash', 1_000_000],
  ['glm-5.3-flash', 1_000_000],
  ['glm-5.3', 1_000_000],
  ['glm-5.4', 1_000_000],
]
const MODEL_WINDOWS = [
  ...parseModelWindows(process.env.GUARDIAN_MODEL_WINDOWS).map((e) => [...e, 'model-map']),
  ...MODEL_WINDOW_TABLE.map((e) => [...e, 'model-table']),
].sort((a, b) => b[0].length - a[0].length)
const ALIAS_MODEL_ENV = [
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_FABLE_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'CLAUDE_CODE_SUBAGENT_MODEL',
]
const LARGE_WINDOW_MARKER = /\[1m\]|[-_/]1m\b/i

/** 日志根（GUARDIAN_LOG_DIR 可重定向，测试与诊断用）。 */
function logDir() {
  return resolveLogDir(root)
}

/** 会话状态文件路径：sessions/<YYYYMMDDHHMMSS>/guardian-state.json；无 sid 返回 null（无键不守卫，静默放行）。 */
function stateFile() {
  if (!sid) return null
  return join(sessionDirOf(root, sid), 'guardian-state.json')
}

/** 跨会话接续摘要：Stop 写最近一次会话收尾，SessionStart 读。 */
function catchupFile() {
  return join(logDir(), 'guardian-last-session-summary.json')
}

/** 旧布局接续摘要（读端兜底 + 迁移源，过渡期后随清理消亡）。 */
function legacyCatchupFile() {
  return join(logDir(), 'state', 'catchup.json')
}

/** 跨会话文件改动流：每次改动追加一行，写冲突检测读 10 分钟窗口。 */
function fileChangesFile() {
  return join(logDir(), 'guardian-file-changes.jsonl')
}

/**
 * 上下文水位状态：内存用短名，落盘用全称（旧文件读取兼容）。
 * @param {object|null} ctx 内存态。
 * @returns {object|null} 落盘态。
 */
function contextToPersisted(ctx) {
  if (!ctx) return null
  return {
    context_percent: ctx.pct ?? 0,
    model: ctx.model || '',
    context_window_tokens: ctx.window ?? 0,
    context_window_source: ctx.windowSource || '',
    warned: Boolean(ctx.warned),
    handoff: Boolean(ctx.handoff),
    compact_blocked: Boolean(ctx.compactBlocked),
    done_hint: Boolean(ctx.doneHint),
  }
}

/**
 * 上下文水位状态：全称落盘态转内存短名（兼容旧文件）。
 * @param {object|null} raw 落盘态。
 * @returns {object|null} 内存态。
 */
function contextFromPersisted(raw) {
  if (!raw) return null
  return {
    pct: Number.isFinite(raw.context_percent) ? raw.context_percent : Number(raw.pct) || 0,
    model: raw.model || '',
    window: raw.context_window_tokens ?? raw.window ?? 0,
    windowSource: raw.context_window_source || raw.windowSource || '',
    warned: Boolean(raw.warned),
    handoff: Boolean(raw.handoff),
    compactBlocked: Boolean(raw.compact_blocked ?? raw.compactBlocked),
    doneHint: Boolean(raw.done_hint ?? raw.doneHint),
  }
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
    return {
      file,
      sigs: {},
      changedFiles: [],
      lastPrompt: '',
      ackedSessions: [],
      remindedSessions: [],
      ctx: null,
      subagents: {},
    } // 超 TTL 视为新会话（隔天续跑不继承旧计数与并发确认表）
  }
  return {
    file,
    sigs: st.failure_signatures || st.sigs || {},
    changedFiles: st.changed_files || st.changedFiles || [],
    lastPrompt: st.last_prompt || st.lastPrompt || '',
    ackedSessions: Array.isArray(st.concurrency_acked_sessions)
      ? st.concurrency_acked_sessions
      : Array.isArray(st.ackedSessions)
        ? st.ackedSessions
        : [],
    remindedSessions: Array.isArray(st.concurrency_reminded_sessions)
      ? st.concurrency_reminded_sessions
      : Array.isArray(st.remindedSessions)
        ? st.remindedSessions
        : [],
    ctx: contextFromPersisted(st.context || st.ctx),
    subagents: st.subagents && typeof st.subagents === 'object' ? st.subagents : {},
  }
}

function saveState(st) {
  if (!st?.file) return
  writeJsonAtomic(st.file, {
    updated_at: new Date().toISOString(),
    session_id: sid,
    failure_signatures: st.sigs,
    changed_files: st.changedFiles || [],
    last_prompt: st.lastPrompt || '',
    concurrency_acked_sessions: st.ackedSessions || [],
    concurrency_reminded_sessions: st.remindedSessions || [],
    context: contextToPersisted(st.ctx),
    subagents: pruneSubagentState(st.subagents || {}),
  })
}

/** 子代理水位状态表按 updated_at 淘汰最旧，防长会话无限增长。 */
function pruneSubagentState(map) {
  const keys = Object.keys(map)
  if (keys.length <= SUBAGENT_STATE_MAX) return map
  keys.sort((a, b) =>
    String(map[a]?.updated_at || '').localeCompare(String(map[b]?.updated_at || '')),
  )
  const out = {}
  for (const k of keys.slice(keys.length - SUBAGENT_STATE_MAX)) out[k] = map[k]
  return out
}

// ── 会话文件改动记录：Edit/Write/NotebookEdit 与 Bash 改动的项目内相对路径 ─────────────
const CHANGED_FILES_MAX = 200
// scratch 豁免：临时文件是工作材料，不是改动范围（stop-line 线上 Bug 2 的修复语义）
const SCRATCH_PREFIXES = [
  '/tmp/',
  '/private/tmp/',
  '/var/tmp/',
  '/var/folders/',
  '/private/var/folders/',
  `${(process.env.TMPDIR || tmpdir()).replace(/\/+$/, '')}/`,
  join(root, '.claude', 'logs') + sep,
]

/**
 * 判定路径是否属于改动记录范围，并给出项目内相对路径。
 * 交接文件豁免按目录（.claude/handoff/ 整目录）+ 文件名正则双保险（正则兼容存量散落文件）。
 * @param {string} file - 绝对路径或相对路径。
 * @returns {{abs: string, rel: string, scratch: boolean, underRoot: boolean, handoff: boolean}} 路径分类结果与项目内相对路径。
 */
function classifyPath(file) {
  const abs = resolve(file)
  const rootAbs = resolve(root)
  const norm = (p) => p.replaceAll('\\', '/')
  const scratch = SCRATCH_PREFIXES.some(
    (p) => norm(abs).startsWith(norm(p)) || norm(file).startsWith(norm(p)),
  )
  const underRoot = norm(abs).startsWith(norm(rootAbs) + sep) // 根外文件不计数（多仓工作不受扰）
  const handoff =
    /^handoff[\w.-]*\.md$/i.test(basename(abs)) ||
    norm(abs).startsWith(norm(join(rootAbs, '.claude', 'handoff')) + sep)
  const rel = underRoot ? norm(abs).slice(norm(rootAbs).length + 1) : ''
  return { abs, rel, scratch, underRoot, handoff }
}

/**
 * 判定会话 cwd 是主工作区还是 linked worktree。
 * 主工作区里 `--git-dir` 与 `--git-common-dir` 指向同一目录；linked worktree 里前者是
 * `<common>/worktrees/<name>`，后者是主检出的 `.git`。非 git 目录返回 unknown（回落旧并发门）。
 * @param {string} dir - 会话 cwd。
 * @returns {'main'|'worktree'|'unknown'} 检出类型。
 */
function checkoutKind(dir) {
  try {
    const out = execFileSync('git', ['-C', dir, 'rev-parse', '--git-dir', '--git-common-dir'], {
      encoding: 'utf8',
      timeout: 2000,
    })
      .trim()
      .split('\n')
    if (out.length < 2 || !out[0] || !out[1]) return 'unknown'
    const abs = (p) => {
      try {
        return realpathSync(resolve(dir, p))
      } catch {
        return resolve(dir, p)
      }
    }
    return abs(out[0]) === abs(out[1]) ? 'main' : 'worktree'
  } catch {
    return 'unknown'
  }
}

/**
 * 目标路径是否被 git 忽略。协作产物与构建输出在主工作区可直接写，不触发写门。
 * 非 git 目录或异常按未忽略处理（由调用方的 checkoutKind 兜底）。
 * @param {string} dir - 会话 cwd。
 * @param {string} absPath - 目标文件绝对路径。
 * @returns {boolean} true 表示 gitignore 覆盖该路径。
 */
function isIgnoredPath(dir, absPath) {
  try {
    execFileSync('git', ['-C', dir, 'check-ignore', '-q', '--no-index', '--', absPath], {
      stdio: 'ignore',
      timeout: 2000,
    })
    return true
  } catch {
    return false
  }
}

/**
 * 把项目内相对路径加入改动记录（去重、环形上限）。
 * @param {{changedFiles: string[]}} st - 会话状态。
 * @param {string} rel - 项目内相对路径。
 * @returns {boolean} 是否新增。
 */
function addChangedFile(st, rel) {
  if (!rel || st.changedFiles.includes(rel)) return false
  st.changedFiles.push(rel)
  if (st.changedFiles.length > CHANGED_FILES_MAX)
    st.changedFiles.splice(0, st.changedFiles.length - CHANGED_FILES_MAX)
  return true
}

const CONFLICT_WINDOW_MS = 10 * 60 * 1000
const FILE_CHANGES_MAX_BYTES = 256 * 1024
const FILE_CHANGES_KEEP = 1000

/**
 * 追加一条跨会话文件改动记录（best-effort；写失败静默）。
 * @param {string} rel - 项目内相对路径。
 * @param {string} tool - 触发工具名。
 */
function appendFileChange(rel, tool) {
  try {
    mkdirSync(dirname(fileChangesFile()), { recursive: true, mode: 0o700 })
    const entry = {
      timestamp: new Date().toISOString(),
      session_id: sid,
      file_path: rel,
      tool,
    }
    appendFileSync(fileChangesFile(), `${JSON.stringify(entry)}\n`, { mode: 0o600 })
  } catch {
    /* 共享改动流写失败不影响主流程 */
  }
}

/**
 * 查 10 分钟内其他会话对同一文件的改动。
 * @param {string} rel - 项目内相对路径。
 * @returns {{session_id: string, file_path: string, timestamp: string, minutes: number}|null} 最近冲突；无冲突返回 null。
 */
function recentConflict(rel) {
  const file = fileChangesFile()
  if (!existsSync(file)) return null
  const now = Date.now()
  let latest = null
  try {
    for (const raw of readFileSync(file, 'utf8').split('\n')) {
      if (!raw.trim()) continue
      let entry
      try {
        entry = JSON.parse(raw)
      } catch {
        continue
      }
      const entrySession = entry?.session_id || entry?.sessionId
      const entryPath = entry?.file_path || entry?.path
      const entryTime = entry?.timestamp || entry?.ts
      if (!entry || entrySession === sid || entryPath !== rel) continue
      const ts = Date.parse(entryTime)
      if (!Number.isFinite(ts) || now - ts > CONFLICT_WINDOW_MS) continue
      if (!latest || ts > Date.parse(latest.timestamp || latest.ts)) {
        latest = { session_id: entrySession, file_path: entryPath, timestamp: entryTime }
      }
    }
  } catch {
    return null
  }
  if (!latest) return null
  return {
    session_id: latest.session_id,
    file_path: latest.file_path,
    timestamp: latest.timestamp,
    minutes: Math.max(0, Math.round((now - Date.parse(latest.timestamp)) / 60000)),
  }
}

/**
 * 扫描并发改动的其他会话，区分两档证据——
 * ① 各会话 guardian-state.json 在并发窗口内更新过（hook 触发持续刷新 updated_at）：
 *    只说明「有活动」，可能是重启残留、早已收工或纯读会话 → 只够提醒，不够拦截；
 * ② 共享改动流窗口内出现过其他会话的改动记录：确定在写 → 才够 deny。
 * 同会话取最新活动与写入证据；自身会话与用户已确认放行（acked）的会话不返回。
 * @param {string[]} acked - 用户已确认放行的会话 id 列表（本会话 state 持久化）。
 * @returns {{sid: string, minutes: number, wrote: boolean, files: {path: string, minutes: number}[]}[]} 并发会话，最近活动的在前；files 为该会话窗口内最近写入（≤3 条，新的在前）。
 */
function detectConcurrentSessions(acked) {
  const now = Date.now()
  const freshest = new Map()
  const seen = (key, at, wrote, filePath) => {
    const prev = freshest.get(key)
    const files = prev?.files || []
    if (filePath)
      files.unshift({ path: filePath, minutes: Math.max(1, Math.round((now - at) / 60000)) })
    if (!prev || prev.at < at)
      freshest.set(key, {
        at,
        wrote: prev?.wrote || false || Boolean(wrote),
        files: files.slice(0, 3),
      })
    else if (filePath) freshest.set(key, { ...prev, wrote: true, files: files.slice(0, 3) })
  }
  // ① 活性状态：每个 hook 触发都刷新本会话状态文件的 updated_at
  let names
  try {
    names = readdirSync(join(logDir(), 'sessions'))
  } catch {
    /* sessions 不存在（首会话）：只看改动流 */
  }
  for (const name of names || []) {
    const st = readJsonAtomic(join(logDir(), 'sessions', name, 'guardian-state.json'))
    const at = Date.parse(String(st?.updated_at || ''))
    const other = String(st?.session_id || '')
    if (!other || other === sid || !Number.isFinite(at) || now - at > CONCURRENT_WINDOW_MS) continue
    seen(other, at, false)
  }
  // ② 共享改动流：其他会话改过任何项目内文件
  try {
    const file = fileChangesFile()
    if (existsSync(file)) {
      for (const raw of readFileSync(file, 'utf8').split('\n')) {
        if (!raw.trim()) continue
        let entry
        try {
          entry = JSON.parse(raw)
        } catch {
          continue
        }
        const entrySession = entry?.session_id || entry?.sessionId
        const ts = Date.parse(String(entry?.timestamp || entry?.ts || ''))
        if (!entrySession || entrySession === sid || !Number.isFinite(ts)) continue
        if (now - ts > CONCURRENT_WINDOW_MS) continue
        seen(entrySession, ts, true, String(entry?.file_path || entry?.path || ''))
      }
    }
  } catch {
    /* 改动流读失败：只看活性状态 */
  }
  return [...freshest.entries()]
    .filter(([key]) => !(acked || []).includes(key))
    .map(([key, v]) => ({
      sid: key,
      minutes: Math.max(1, Math.round((now - v.at) / 60000)),
      wrote: v.wrote,
      files: v.files,
    }))
    .sort((a, b) => a.minutes - b.minutes)
}

/** 共享改动流超过阈值时保留最近 N 行（SessionStart 调用，best-effort）。 */
function pruneFileChanges() {
  const file = fileChangesFile()
  try {
    if (!existsSync(file) || statSync(file).size <= FILE_CHANGES_MAX_BYTES) return
    const lines = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => line.trim())
    const kept = lines.slice(-FILE_CHANGES_KEEP).join('\n')
    const tmp = `${file}.tmp`
    writeFileSync(tmp, kept ? `${kept}\n` : '')
    renameSync(tmp, file)
  } catch {
    /* 裁剪失败静默；下次 SessionStart 再试 */
  }
}

/**
 * Stop 时写跨会话接续摘要（最近指令 + 改动记录）。
 * @param {{changedFiles?: string[], lastPrompt?: string}} st - 会话状态。
 */
function writeCatchup(st) {
  if (!st || !sid) return
  writeJsonAtomic(catchupFile(), {
    updated_at: new Date().toISOString(),
    session_id: sid,
    last_prompt: st.lastPrompt || '',
    changed_files: (st.changedFiles || []).slice(-50),
  })
}

/**
 * 读跨会话接续摘要；24h 外视为过期。
 * @returns {{updated_at: string, session_id: string, last_prompt: string, changed_files: string[]}|null} 接续摘要；缺失/过期返回 null。
 */
function readCatchup() {
  let st = readJsonAtomic(catchupFile())
  if (!st) st = readJsonAtomic(legacyCatchupFile()) || {} // 旧布局兜底（迁移前的首次 SessionStart）
  const updatedAt = st?.updated_at || st?.updatedAt
  if (!updatedAt || Date.now() - Date.parse(updatedAt) > STATE_TTL_MS) return null
  const changed = st.changed_files || st.changedFiles || st.changed
  return {
    updated_at: updatedAt,
    session_id: st.session_id || st.sessionId || '',
    last_prompt: st.last_prompt || st.lastPrompt || '',
    changed_files: Array.isArray(changed) ? changed : [],
  }
}

/** 当前工作树未提交条目数；非 git 仓库/读取失败返回 null。 */
function gitDirtyCount() {
  try {
    const out = execFileSync('git', ['-C', root, 'status', '--porcelain'], {
      encoding: 'utf8',
      timeout: 2000,
    })
    return out.split('\n').filter((line) => line.trim()).length
  } catch {
    return null
  }
}

/**
 * 把接续摘要格式化为 SessionStart 注入文本（≤6 行）。
 * @param {{updated_at: string, session_id: string, last_prompt: string, changed_files: string[]}} st - 接续摘要。
 * @returns {string} 注入文本。
 */
function formatCatchup(st) {
  const files = st.changed_files.slice(-5)
  const more = st.changed_files.length - files.length
  const when = String(st.updated_at).replace('T', ' ').slice(0, 16)
  const sid8 = String(st.session_id || '').slice(0, 8)
  const lines = [
    `上次会话留下的状态（${when}${sid8 ? `，会话 ${sid8}` : ''}）：`,
    `- 最后指令：${st.last_prompt || '（未记录）'}`,
    `- 改动 ${st.changed_files.length} 文件：${files.length ? files.join(', ') : '（无）'}${more > 0 ? ` 等 ${more} 个` : ''}`,
  ]
  const dirty = gitDirtyCount()
  if (dirty !== null) lines.push(`- 当前未提交：${dirty} 项（继续前先看 git status）`)
  return lines.join('\n')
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

const TRANSCRIPT_TAIL_BYTES = 512 * 1024

/**
 * 从 transcript 尾部找最后一条 assistant usage，返回输入侧总 tokens 与该条模型标识。
 * @param {string|undefined} path - hook 输入 transcript_path（可能带 ~）。
 * @returns {{tokens: number, model: string}|null} 文件不可读/无 usage 返回 null。
 */
function lastAssistantUsage(path) {
  try {
    const file = String(path || '').replace(/^~(?=\/)/, process.env.HOME || '')
    if (!file) return null
    const fd = openSync(file, 'r')
    try {
      const size = fstatSync(fd).size
      if (size <= 0) return null
      const start = Math.max(0, size - TRANSCRIPT_TAIL_BYTES)
      const buf = Buffer.alloc(size - start)
      readSync(fd, buf, 0, buf.length, start)
      const lines = buf.toString('utf8').split('\n')
      if (start > 0) lines.shift() // 截断窗口的首行可能不完整
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i].trim()
        if (!line) continue
        let entry
        try {
          entry = JSON.parse(line)
        } catch {
          continue
        }
        const u = entry?.message?.usage
        if (!u) continue
        const tokens =
          Number(u.input_tokens || 0) +
          Number(u.cache_read_input_tokens || 0) +
          Number(u.cache_creation_input_tokens || 0)
        if (tokens > 0) return { tokens, model: String(entry.message.model || '') }
      }
      return null
    } finally {
      closeSync(fd)
    }
  } catch {
    return null
  }
}

/** 窗口值归一化：纯数字或带 k/m 后缀（1m / 200k）；非法返回 0。 */
function parseWindowValue(raw) {
  const m = String(raw || '')
    .trim()
    .toLowerCase()
    .match(/^(\d+(?:\.\d+)?)([mk])?$/)
  if (!m) return 0
  const mult = m[2] === 'm' ? 1_000_000 : m[2] === 'k' ? 1_000 : 1
  return Math.round(Number(m[1]) * mult)
}

/** 解析 GUARDIAN_MODEL_WINDOWS（"模型子串=窗口,..."）；最长键优先，具体覆盖宽泛。 */
function parseModelWindows(raw) {
  const out = []
  for (const item of String(raw || '').split(',')) {
    const i = item.indexOf('=')
    if (i <= 0) continue
    const key = item.slice(0, i).trim().toLowerCase()
    const tokens = parseWindowValue(item.slice(i + 1))
    if (key && tokens > 0) out.push([key, tokens])
  }
  return out.sort((a, b) => b[0].length - a[0].length)
}

/**
 * 解析上下文窗口分母与来源（日志对账用）。
 * 优先级：显式窗口 → 项目映射 / 内置窗口表 → 模型名 [1m] → 代理别名环境变量 → 1M 默认。
 * @param {string} model - transcript 里的 message.model（可能被代理网关改写成上游别名）。
 * @returns {{tokens: number, source: string}} 窗口 tokens 与来源标识。
 */
function resolveContextWindow(model) {
  if (CONTEXT_WINDOW_CFG) return { tokens: CONTEXT_WINDOW_CFG, source: 'config' }
  const name = String(model || '').toLowerCase()
  for (const [key, tokens, source] of MODEL_WINDOWS) {
    if (name.includes(key)) return { tokens, source }
  }
  if (LARGE_WINDOW_MARKER.test(name)) return { tokens: 1_000_000, source: 'model-marker' }
  // 模型名不像 Claude 模型（网关改写）时，别名配置里通常还留着 Claude 侧的 [1M] 标记
  if (!name.includes('claude-')) {
    for (const key of ALIAS_MODEL_ENV) {
      if (LARGE_WINDOW_MARKER.test(String(process.env[key] || ''))) {
        return { tokens: 1_000_000, source: 'env-alias' }
      }
    }
  }
  return { tokens: 1_000_000, source: 'default' }
}

/** 上下文窗口分母：与官方 auto-compact 窗口取小，返回 tokens 与来源标识（主会话与子代理同口径）。 */
function contextWindowOf(model) {
  const resolved = resolveContextWindow(model)
  const nominal = resolved.tokens
  const windowTokens = AUTO_COMPACT_WINDOW > 0 ? Math.min(nominal, AUTO_COMPACT_WINDOW) : nominal
  const windowSource =
    AUTO_COMPACT_WINDOW > 0 && AUTO_COMPACT_WINDOW < nominal ? 'auto-compact' : resolved.source
  return { windowTokens, windowSource }
}

/**
 * 读 transcript 尾部：最后一条 assistant usage（tokens + model）与最后一条 compact_boundary 的 preTokens。
 * @param {string|undefined} path - transcript 路径（可带 ~）。
 * @param {number} [maxBytes] - 尾部读取窗口大小。
 * @returns {{tokens: number|null, model: string, compactPreTokens: number|null}|null} 不可读或无信息返回 null。
 */
function transcriptTailInfo(path, maxBytes = TRANSCRIPT_TAIL_BYTES) {
  try {
    const file = String(path || '').replace(/^~(?=\/)/, process.env.HOME || '')
    if (!file) return null
    const fd = openSync(file, 'r')
    try {
      const size = fstatSync(fd).size
      if (size <= 0) return null
      const start = Math.max(0, size - maxBytes)
      const buf = Buffer.alloc(size - start)
      readSync(fd, buf, 0, buf.length, start)
      const lines = buf.toString('utf8').split('\n')
      if (start > 0) lines.shift() // 截断窗口的首行可能不完整
      let tokens = null
      let model = ''
      let compactPreTokens = null
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i].trim()
        if (!line) continue
        let entry
        try {
          entry = JSON.parse(line)
        } catch {
          continue
        }
        if (tokens === null) {
          const u = entry?.message?.usage
          if (u) {
            const t =
              Number(u.input_tokens || 0) +
              Number(u.cache_read_input_tokens || 0) +
              Number(u.cache_creation_input_tokens || 0)
            if (t > 0) {
              tokens = t
              model = String(entry.message.model || '')
            }
          }
        }
        if (compactPreTokens === null) {
          const pre = Number(entry?.compactMetadata?.preTokens)
          if (Number.isFinite(pre) && pre > 0) compactPreTokens = pre
        }
        if (tokens !== null && compactPreTokens !== null) break
      }
      if (tokens === null && compactPreTokens === null) return null
      return { tokens, model, compactPreTokens }
    } finally {
      closeSync(fd)
    }
  } catch {
    return null
  }
}

/** 子代理专属扫描窗口：SubagentStop 收尾时多扫一点，尽量发现较早的自动压缩边界。 */
const SUBAGENT_STOP_SCAN_BYTES = 2 * 1024 * 1024

/** 子代理 transcript 路径：SubagentStop 直接给 agent_transcript_path；工具事件由主 transcript 推导。 */
function subagentTranscriptPath(payload) {
  if (payload?.agent_transcript_path) return String(payload.agent_transcript_path)
  const id = String(payload?.agent_id || '').trim()
  const mainPath = String(payload?.transcript_path || '').replace(
    /^~(?=\/)/,
    process.env.HOME || '',
  )
  if (!id || !mainPath) return null
  const base = join(dirname(mainPath), basename(mainPath).replace(/\.jsonl$/i, ''), 'subagents')
  const names = id.startsWith('agent-') ? [`${id}.jsonl`] : [`agent-${id}.jsonl`, `${id}.jsonl`]
  for (const name of names) {
    const p = join(base, name)
    if (existsSync(p)) return p
  }
  return null
}

/**
 * 子代理上下文水位：读子代理自己的 transcript，返回占用与压缩边界信息。
 * 主会话口径（contextWindowOf）复用，不另立阈值体系。
 * @param {object} payload - hook stdin JSON（工具事件需带 transcript_path + agent_id，或 agent_transcript_path）。
 * @param {number} [maxBytes] - transcript 尾部扫描窗口。
 * @returns {object|null} 水位信息；读不到返回 null。
 */
function subagentWater(payload, maxBytes = TRANSCRIPT_TAIL_BYTES) {
  const path = subagentTranscriptPath(payload)
  if (!path) return null
  const info = transcriptTailInfo(path, maxBytes)
  if (!info) return null
  const { windowTokens, windowSource } = contextWindowOf(info.model)
  const tokens = info.tokens
  const pct = tokens !== null ? Math.min(100, Math.round((tokens / windowTokens) * 100)) : null
  const compactPreTokens = info.compactPreTokens
  const compactPct =
    compactPreTokens !== null
      ? Math.min(100, Math.round((compactPreTokens / windowTokens) * 100))
      : null
  const effectivePct = Math.max(pct ?? 0, compactPct ?? 0)
  return {
    path,
    tokens,
    model: info.model,
    windowTokens,
    windowSource,
    pct,
    compactPreTokens,
    compactPct,
    effectivePct,
    compacted: compactPreTokens !== null,
  }
}

/** 子代理水位档位：已发生自动压缩按临界档处理（状态已受损，先收尾）。 */
function subagentTier(water) {
  if (!water) return 'safe'
  if (water.compacted || water.effectivePct >= CONTEXT_CRITICAL) return 'critical'
  if (water.effectivePct >= CONTEXT_HANDOFF) return 'handoff'
  if (water.effectivePct >= CONTEXT_WARN) return 'warn'
  return 'safe'
}

/** 子代理水位档位序：safe < warn < handoff < critical（用于按档位去重提醒）。 */
const SUBAGENT_TIER_RANK = { safe: 0, warn: 1, handoff: 2, critical: 3 }

/** 子代理收敛话术：按档位给出可执行收尾指令（注入 additionalContext / deny reason 共用）。 */
function subagentGuidance(tier, water) {
  const pct = water.effectivePct
  const compacted = water.compacted ? '（已发生自动压缩）' : ''
  if (tier === 'critical') {
    return (
      `子代理上下文水位约 ${pct}%${compacted}：停止扩展调研与新的工具调用，不要再重试被拒的同类工具。` +
      '立即把已确认的结论、证据路径（file:line 或命令输出要点）、未完成项与下一步作为最终答复返回；' +
      '有写文件能力可先用 Write 把检查点写到项目内文件并在答复里给出路径。'
    )
  }
  if (tier === 'handoff') {
    return (
      `子代理上下文水位约 ${pct}%${compacted}（已到收尾线）：停止扩展调研，只做收尾。` +
      '把最终答复整理为：已确认结论 / 证据路径 / 未完成项与下一步；' +
      '有写文件能力可先把检查点落盘并在答复里给出路径。'
    )
  }
  return (
    `子代理上下文水位约 ${pct}%：开始收敛。优先把已验证的结论与证据（file:line 或命令输出要点）写进最终答复，` +
    '不要开展新的调研方向；有未完成项直接写明。'
  )
}

/** 子代理收尾拦截文案：不写交接文件、不拉新会话，只要求结构化收尾答复。 */
function subagentStopReason(water) {
  const pct = water.effectivePct
  return (
    `子代理上下文水位约 ${pct}%${water.compacted ? '（已发生自动压缩）' : ''}，本轮不能直接结束：` +
    '不要继续调研，把最终答复整理成四段——已确认结论 / 证据路径（file:line 或命令输出要点）/ 未完成项 / 下一步；' +
    '有写文件能力可先把检查点写到项目内文件并在答复里给出路径。整理完再次结束即放行。'
  )
}

/** 取子代理水位状态条目（按 agent_id 键，存主会话 state.subagents）。 */
function subagentStateOf(st, agentId) {
  if (!st.subagents || typeof st.subagents !== 'object') st.subagents = {}
  let s = st.subagents[agentId]
  if (!s || typeof s !== 'object') {
    s = { percent: 0, peak: 0, reminded: '', denied: false, updated_at: '' }
    st.subagents[agentId] = s
  }
  return s
}

/** 子代理扩展类工具（临界档拒绝）：会继续消耗/扩展上下文的调研与执行工具。 */
function isExpansionTool(toolName) {
  const t = String(toolName || '')
  return (
    /^(Read|Grep|Glob|WebSearch|WebFetch|Bash|PowerShell|Agent|Skill)$/.test(t) ||
    t.startsWith('mcp__')
  )
}

/** Stop 通过 hookSpecificOutput.additionalContext 继续。 */
function stopFeedback(text) {
  ctx('Stop', text)
}

/** 交接目录（统一落点 .claude/handoff/）。 */
function handoffDir() {
  return join(root, '.claude', 'handoff')
}

/**
 * 读取 .claude/handoff/ 下全部交接的 frontmatter，按文件名倒序（时间新→旧）。
 * @returns {Array<{name: string, meta: Record<string,string>}>} 交接条目。
 */
function readHandoffItems() {
  const items = []
  try {
    const names = readdirSync(handoffDir())
      .filter((n) => /^handoff[\w.-]*\.md$/i.test(n))
      .sort()
      .reverse()
    for (const name of names) {
      try {
        const text = readFileSync(join(handoffDir(), name), 'utf8')
        const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)
        if (!m) continue
        const meta = {}
        for (const line of m[1].split(/\r?\n/)) {
          const kv = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/)
          if (kv) meta[kv[1]] = kv[2].trim()
        }
        items.push({ name, meta })
      } catch {
        /* 跳过损坏文件 */
      }
    }
  } catch {
    /* 目录缺失 = 无交接 */
  }
  return items
}

/** 待续接交接：status=active（单一活跃槽，正常至多一份）。 */
function activeHandoffs() {
  return readHandoffItems().filter((it) => String(it.meta.status ?? '').trim() === 'active')
}

/**
 * ISO 时间转 `YYYY-MM-DD HH:mm`（用户可见文本用，不依赖 locale）。
 * @param {string} iso - ISO 时间串。
 * @returns {string} 可读时间；无法解析时原样返回。
 */
function fmtStamp(iso) {
  const s = String(iso || '')
  return /^\d{4}-\d{2}-\d{2}T/.test(s) ? `${s.slice(0, 10)} ${s.slice(11, 16)}` : s || '未知时间'
}

/** handoff.sh 可执行前缀（提示文案用；插件根缺失时退回仓库相对路径）。 */
function handoffSh() {
  const pluginRoot = String(process.env.CLAUDE_PLUGIN_ROOT || '').trim()
  const script = pluginRoot
    ? join(pluginRoot, 'scripts', 'handoff.sh')
    : 'plugins/guardian/scripts/handoff.sh'
  return `bash "${script}"`
}

/**
 * 工作空间租约闸门：他人持有时按 GUARDIAN_LEASE_MODE 提醒或拒绝。
 * remind 档不在这里输出（避免 ctx 提前 exit 跳过预算计数），把文案交给调用方合并。
 * @param {string} key - `delivery:<id>`。
 * @returns {{denied: boolean, note: string}} 是否拒绝写入与合并进提醒的文案。
 */
function leaseGate(key) {
  if (LEASE_MODE === 'off') return { denied: false, note: '' }
  let out
  try {
    out = acquireLease(logDir(), key, { by: sid, ttlMs: LEASE_TTL_MS })
  } catch {
    return { denied: false, note: '' } // 租约存储不可用：fail-open，退回原有预算守卫
  }
  if (out.result !== 'conflict') {
    logEvent(
      root,
      {
        plugin: 'guardian',
        hook: 'workspace-lease',
        event: 'PreToolUse',
        workspace_key: key,
        action: `lease-${out.result}`,
        lease_fence: out.lease.fence,
      },
      payload,
    )
    return { denied: false, note: '' }
  }
  const pluginRoot = String(process.env.CLAUDE_PLUGIN_ROOT || '').trim()
  const leaseScript = pluginRoot
    ? join(pluginRoot, 'scripts', 'lease.sh')
    : 'plugins/guardian/scripts/lease.sh'
  const text =
    `这个工作空间正由另一个会话写入（${out.lease.by}，最近写入 ${fmtStamp(out.lease.renewed)}）。\n` +
    `同时改会互相覆盖：等对方收尾后再写；若那个会话已经结束，运行 \`bash "${leaseScript}" release ${key}\` 接管（租约 ${Math.round(LEASE_TTL_MS / 60000)} 分钟后自动过期）。`
  logEvent(
    root,
    {
      plugin: 'guardian',
      hook: 'workspace-lease',
      event: 'PreToolUse',
      workspace_key: key,
      action: 'lease-conflict',
      lease_fence: out.lease.fence,
    },
    payload,
  )
  if (LEASE_MODE === 'deny') {
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'deny',
          permissionDecisionReason: text,
        },
      }),
    )
    return { denied: true, note: '' }
  }
  return { denied: false, note: text }
}

/**
 * 官方 Stop 输入的 background_tasks 提取可读名字（结构未知时防御式跳过）。
 * @param {unknown} bt - payload.background_tasks（数组或缺失）。
 * @returns {string[]} 最多 5 个任务名。
 */
function backgroundTaskNames(bt) {
  if (!Array.isArray(bt)) return []
  return bt
    .map((t) => (typeof t === 'string' ? t : t?.name || t?.label || t?.id || ''))
    .filter(Boolean)
    .map(String)
    .slice(0, 5)
}

// ── 事件校验与状态锁 ────────────────────────────────────────────────────────
// 每个 subcommand 只允许来自一个宿主事件：hooks.json 错配或事件改名时静默丢弃并留痕，
// 避免把一种生命周期当成另一种（例如 PostToolUse 误挂到 failure 子命令）。
const MODE_EVENTS = {
  failure: 'PostToolUseFailure',
  postok: 'PostToolUse',
  prewrite: 'PreToolUse',
  subguard: 'PreToolUse',
  prompt: 'UserPromptSubmit',
  session: 'SessionStart',
  context: 'Stop',
  subagent: 'SubagentStop',
  precompact: 'PreCompact',
  end: 'SessionEnd',
}
// 需要读-改-写会话状态的 mode：进程存活期间持锁，退出时（含 process.exit）释放。
const STATE_LOCK_MODES = new Set([
  'failure',
  'postok',
  'prewrite',
  'subguard',
  'prompt',
  'context',
  'subagent',
  'end',
  'precompact',
])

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
    // Bash 改动的文件并入会话改动记录（bashEditDiff 尽力而为，缺失/不完整时静默跳过）
    let added = 0
    const changedByBash = payload.tool_response?.bashEditDiff?.changedFiles
    if (Array.isArray(changedByBash)) {
      for (const f of changedByBash) {
        if (typeof f !== 'string' || !f) continue
        const c = classifyPath(f)
        if (c.scratch || c.handoff || !c.underRoot) continue
        appendFileChange(c.rel, 'Bash')
        if (addChangedFile(st, c.rel)) added += 1
      }
    }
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
    if (added > 0) {
      logEvent(
        root,
        {
          plugin: 'guardian',
          hook: 'file-changes',
          event: 'PostToolUse',
          added_file_count: added,
          total_changed_files: st.changedFiles.length,
          action: 'add',
        },
        payload,
      )
    }
    if (cleared > 0 || added > 0) saveState(st)
    process.exit(0)
  }

  if (mode === 'prewrite') {
    if (!sid) process.exit(0)
    const file = String(
      payload.tool_input?.file_path ||
        payload.tool_input?.notebook_path ||
        payload.tool_input?.path ||
        payload.tool_input?.file ||
        '',
    )
    if (!file) process.exit(0)
    const { rel, scratch, handoff, underRoot } = classifyPath(file)
    if (handoff && underRoot) {
      // 交接文件落盘观测：豁免预算的同时留痕（触发链「注入 → 写文件 → validate/spawn」的中间一环）
      logEvent(
        root,
        {
          plugin: 'guardian',
          hook: 'write-guard',
          event: 'PreToolUse',
          file_path: clip(rel, 120),
          action: 'handoff-write',
        },
        payload,
      )
      process.exit(0)
    }
    if (scratch || !underRoot) process.exit(0)
    // 交付/规格工作空间租约：他人持有且未过期时按 GUARDIAN_LEASE_MODE 提醒或拒绝
    const leaseKey = workspaceKey(rel)
    let leaseNote = ''
    let concurrencyNote = ''
    if (leaseKey) {
      const gate = leaseGate(leaseKey)
      if (gate.denied) process.exit(0)
      leaseNote = gate.note
    }
    const st = loadState()
    if (!st) process.exit(0)
    // 主工作区写门：主检出是集成检出，写项目内文件前先派生 worktree，无条件拦。
    // gitignore 覆盖的协作产物放行；linked worktree 内放行。
    // 租约冲突（leaseNote 非空）时让位：工作空间级冲突 lease 已给精确处置（等对方/接管）。
    const where = checkoutKind(root)
    // 隔离建议里的分支名前缀：本会话前 8 位，取不到用占位符
    const sessionTag = sid ? `session-${sid.slice(0, 8)}` : 'session-<会话前8位>'
    if (
      MAIN_CHECKOUT_MODE === 'deny' &&
      !leaseNote &&
      where === 'main' &&
      !isIgnoredPath(root, file)
    ) {
      const note =
        `主工作区是集成检出，不承载写操作：${rel}\n` +
        `先派生 worktree 再改：用 EnterWorktree 工具，name 传 ${sessionTag}-<任务短名>（如 ${sessionTag}-fix-login）；` +
        `没有这个工具就 git worktree add -b 同名分支 .claude/worktrees/同名。\n` +
        `已写下的改动一并带过去：优先临时 WIP 提交；必须暂存时用带唯一标记的 git stash push -u -m <标记>，` +
        `进 worktree 后 apply 对应 sha，不用 pop。`
      logEvent(
        root,
        {
          plugin: 'guardian',
          hook: 'write-guard',
          event: 'PreToolUse',
          file_path: clip(rel, 120),
          action: 'main-checkout-deny',
        },
        payload,
      )
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: note,
          },
        }),
      )
      process.exit(0)
    }
    // 并发改动硬门：仅在拿不到 worktree 上下文（非 git 项目）时兜底。
    // linked worktree 内不互相拦（各写各的树，冲突留给归并）。
    const legacyConcurrency = where === 'unknown'
    if (
      CONCURRENCY_MODE !== 'off' &&
      !leaseNote &&
      legacyConcurrency &&
      !rel.startsWith('.claude/worktrees/')
    ) {
      const concurrent = detectConcurrentSessions(st.ackedSessions)
      // 证据分级：窗口内真的写过文件（writers）才够 deny；纯活动痕迹（重启残留/收工/纯读）只提醒一次。
      // 并发文案统一并进流程尾部的 conflictText 输出点（ctx 内部会 exit，在 saveState 前调用会截断记账）
      const writers = concurrent.filter((c) => c.wrote)
      if (writers.length > 0) {
        const sameFile = recentConflict(rel)
        const evidence = writers
          .slice(0, 3)
          .map((c) => {
            const files = c.files.map((f) => f.path).join('、') || '（路径未记录）'
            return `- 会话 ${c.sid.slice(0, 8)} ${c.minutes} 分钟前在改：${files}`
          })
          .join('\n')
        concurrencyNote =
          `检测到 ${writers.length} 个会话正在本仓写文件：\n${evidence}\n` +
          `先转入独立 worktree 再改：用 EnterWorktree 工具，name 传 ${sessionTag}-<任务短名>（如 ${sessionTag}-fix-login）；` +
          `没有这个工具就手动 git worktree add -b ${sessionTag}-<任务短名>。已有未提交改动一并带过去，主工作区留给对方。` +
          (sameFile && writers.some((c) => c.sid === sameFile.session_id)
            ? `\n且 ${rel} ${sameFile.minutes} 分钟前刚被它改过。`
            : '') +
          `如果对方其实已经结束，回一条用户消息即可放行。`
        logEvent(
          root,
          {
            plugin: 'guardian',
            hook: 'write-guard',
            event: 'PreToolUse',
            file_path: clip(rel, 120),
            concurrent_session_count: writers.length,
            action: CONCURRENCY_MODE === 'deny' ? 'concurrent-deny' : 'concurrent-remind',
          },
          payload,
        )
        if (CONCURRENCY_MODE === 'deny') {
          process.stdout.write(
            JSON.stringify({
              hookSpecificOutput: {
                hookEventName: 'PreToolUse',
                permissionDecision: 'deny',
                permissionDecisionReason: concurrencyNote,
              },
            }),
          )
          process.exit(0)
        }
      } else if (concurrent.length > 0) {
        // 纯活动、零写入：一次性提醒（同源窗口内不重复），不拦截
        const remindedAt = new Map(
          (st.remindedSessions || []).map((r) => [r.sid, Date.parse(r.at)]),
        )
        const toRemind = concurrent.filter(
          (c) =>
            !Number.isFinite(remindedAt.get(c.sid)) ||
            Date.now() - remindedAt.get(c.sid) > CONCURRENT_WINDOW_MS,
        )
        if (toRemind.length > 0) {
          const listText = toRemind
            .slice(0, 3)
            .map((c) => `会话 ${c.sid.slice(0, 8)}（${c.minutes} 分钟前活动）`)
            .join('、')
          const iso = new Date().toISOString()
          for (const c of toRemind) {
            st.remindedSessions = [
              ...(st.remindedSessions || []).filter((r) => r.sid !== c.sid),
              { sid: c.sid, at: iso },
            ]
          }
          if (st.remindedSessions.length > 20) st.remindedSessions = st.remindedSessions.slice(-20)
          concurrencyNote =
            `有 ${toRemind.length} 个会话近期在本仓活动（可能已结束或只是在看代码）：${listText}。` +
            `写入前先 git status 看未提交改动是否与你要改的文件有交集；` +
            `有交集或对方确实在改，先转独立 worktree（EnterWorktree 工具，name 传 ${sessionTag}-<任务短名>）；无关可忽略这条提醒。`
          logEvent(
            root,
            {
              plugin: 'guardian',
              hook: 'write-guard',
              event: 'PreToolUse',
              file_path: clip(rel, 120),
              concurrent_session_count: toRemind.length,
              action: 'concurrent-activity-remind',
            },
            payload,
          )
        }
      }
    }
    const conflict = recentConflict(rel)
    const conflictText = [
      conflict
        ? `注意：${rel} 在 ${conflict.minutes} 分钟前被另一个会话改过；覆盖前先用 git diff 确认。`
        : '',
      leaseNote,
      concurrencyNote,
    ]
      .filter(Boolean)
      .join('\n')
    addChangedFile(st, rel)
    appendFileChange(rel, payload.tool_name || 'Edit')
    saveState(st)
    if (conflictText) ctx('PreToolUse', conflictText)
    process.exit(0)
  }

  if (mode === 'prompt') {
    const st = loadState()
    if (!st) process.exit(0)
    const prompt = String(payload.prompt || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 200)
    if (prompt) st.lastPrompt = prompt
    // 并发确认：人回消息 = 对此刻在场的并发会话知情放行（并发门 deny 文案承诺的重新授权出口）。
    // 只放行已确认的源；新会话出现仍会触发新的拦截。
    const ackedBefore = st.ackedSessions.length
    if (CONCURRENCY_MODE !== 'off') {
      for (const c of detectConcurrentSessions([])) {
        if (!st.ackedSessions.includes(c.sid)) st.ackedSessions.push(c.sid)
      }
      if (st.ackedSessions.length > 20) st.ackedSessions = st.ackedSessions.slice(-20)
    }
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
    if (dirty || prompt || st.ackedSessions.length !== ackedBefore) saveState(st)
    process.exit(0)
  }

  if (mode === 'session') {
    // 旧布局一次性迁移：接续摘要与本会话守卫状态搬新位（读端另有兜底，搬迁只为清干净旧文件）
    try {
      const legacyDir = join(logDir(), 'state')
      const oldCatchup = join(legacyDir, 'catchup.json')
      if (!existsSync(catchupFile()) && existsSync(oldCatchup))
        renameSync(oldCatchup, catchupFile())
      const newState = stateFile()
      if (newState && sid) {
        const oldState = join(legacyDir, `guardian-${sid}.json`)
        if (!existsSync(newState) && existsSync(oldState)) {
          mkdirSync(dirname(newState), { recursive: true, mode: 0o700 })
          renameSync(oldState, newState)
        }
      }
      const oldLeases = join(legacyDir, 'leases.json')
      const newLeases = join(logDir(), 'guardian-lease-state.json')
      if (!existsSync(newLeases) && existsSync(oldLeases)) renameSync(oldLeases, newLeases)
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
    // 压缩重注入：上下文压缩后把守卫状态重新交给模型（hook 是压缩丢不掉的确定性记忆）
    pruneFileChanges()
    const source = String(payload.source || '')
    const sessionParts = []
    if (source === 'compact') {
      // 新压缩周期开始：解除 PreCompact 的一代拦截锁
      const st = loadState()
      if (st && st.ctx?.compactBlocked) {
        st.ctx.compactBlocked = false
        saveState(st)
      }
      if (st) {
        const worst = Object.values(st.sigs).sort((a, b) => b.failure_count - a.failure_count)[0]
        if (st.changedFiles.length > 0 || worst) {
          const parts = []
          if (worst)
            parts.push(
              `同一操作最多失败 ${worst.failure_count} 次（${clip(worst.display_text || `${worst.command_signature} → ${worst.error_signature}`, 120)}）`,
            )
          if (st.changedFiles.length > 0) parts.push(`会话改动 ${st.changedFiles.length} 文件`)
          sessionParts.push(`上下文压缩前保留的状态：${parts.join('；')}。`)
        }
      }
    } else if (source !== 'clear') {
      const prev = readCatchup()
      if (prev) sessionParts.push(formatCatchup(prev))
    }
    // 交接接手：除 clear（用户清空重来）外，任何会话起点都检查 active 交接并指路 + 留痕。
    // 单一活跃槽：没有认领与所有权判定，多条 active 属人工改文件造成的异常，列出并要求 activate 选定。
    if (source !== 'clear') {
      const items = readHandoffItems()
      const actives = items.filter((it) => String(it.meta.status ?? '').trim() === 'active')
      const blockedCount = items.filter(
        (it) => String(it.meta.status ?? '').trim() === 'blocked',
      ).length
      const sh = handoffSh()
      if (actives.length > 0) {
        const first = actives[0]
        let text
        if (actives.length > 1) {
          const listed = actives
            .slice(0, 3)
            .map((it) => `- .claude/handoff/${it.name}（来自会话 ${it.meta.from || '?'}）`)
            .join('\n')
          text =
            `检测到 ${actives.length} 份 active 交接（异常，正常至多一份）：\n${listed}\n` +
            `先用 \`${sh} activate .claude/handoff/<要保留的文件>\` 选定一份（其余自动置 superseded），再通读它的上下文按 Next move 接手。`
        } else {
          text =
            `有待续接的交接文件：.claude/handoff/${first.name}（来自会话 ${first.meta.from || '?'}）。\n` +
            `接手第一步先跑 \`${sh} validate .claude/handoff/${first.name}\`（旧格式缺节按报错补齐）；通过后先通读交接文件：User ask 的原始约束、What is true 的已确认结论与决定、What is ruled out 的排除项与 Do not，继承会话上下文后再按 Next move 接着做；方向不明或需要用户拍板就把 status 改为 blocked 停手，不猜着改。任务真完成把 status 改为 done；需要再交接就跑 \`${sh} new <slug>\` 写新一代（validate 通过后本代自动置 superseded）。`
        }
        sessionParts.push(text)
        logEvent(
          root,
          {
            plugin: 'guardian',
            hook: 'handoff-guard',
            event: 'SessionStart',
            handoff_file: clip(first.name, 120),
            handoff_from_session_id: first.meta.from || '',
            active_handoff_count: actives.length,
            action: 'handoff-resume',
          },
          payload,
        )
      }
      if (blockedCount > 0) {
        sessionParts.push(
          `另有 ${blockedCount} 份 blocked 交等待解除（\`${sh} status\` 查看）；解除时跑 \`${sh} activate <file>\`。`,
        )
      }
    }
    if (sessionParts.length > 0) ctx('SessionStart', sessionParts.join('\n\n'))
    process.exit(0)
  }

  if (mode === 'end') {
    // SessionEnd：只做轻量收尾（1.5 秒共享预算），把最终接续摘要落盘。
    const st = loadState()
    if (st) writeCatchup(st)
    process.exit(0)
  }

  if (mode === 'precompact') {
    // 手动 /compact 是用户主动，不拦。
    if (String(payload.trigger || '') !== 'auto') process.exit(0)
    if (activeHandoffs().length > 0) process.exit(0) // 已有 active 交接，放行压缩
    const st = loadState()
    if (st?.ctx?.compactBlocked) process.exit(0) // 本压缩窗口已拦过一代，放行（防反复拦截）
    // 溢出恢复让路：官方语义里为「从上下文超限错误恢复」触发的压缩被 block 会让底层错误显现、
    // 当前请求直接失败。水位 ≥ 95% 的压缩几乎必然是恢复型，拦了只白丢一轮请求——直接放行。
    if ((st?.ctx?.pct ?? 0) >= OVERFLOW_RELEASE_PCT) {
      logEvent(
        root,
        {
          plugin: 'guardian',
          hook: 'handoff-guard',
          event: 'PreCompact',
          action: 'release-overflow',
        },
        payload,
      )
      process.exit(0)
    }
    if (st) {
      st.ctx = { pct: 0, warned: false, handoff: false, ...(st.ctx || {}), compactBlocked: true }
      saveState(st)
    }
    logEvent(
      root,
      {
        plugin: 'guardian',
        hook: 'handoff-guard',
        event: 'PreCompact',
        action: 'block',
      },
      payload,
    )
    // 官方语义：主动型压缩（auto 窗口/空闲压缩）被 block 即跳过、对话继续——给一次写交接的机会
    process.stdout.write(
      JSON.stringify({
        decision: 'block',
        reason:
          `上下文即将压缩但还没有交接文件。先跑 \`${handoffSh()} new <slug>\` 在 .claude/handoff/ 建骨架（status: draft），` +
          '按 guardian:handoff-template 各节补全正文（User ask 保留原话；What is ruled out / Next move / Do not 必填），' +
          `再跑 \`${handoffSh()} validate <交接文件>\`（通过自动置 active），然后跑 \`${handoffSh()} prompt <交接文件>\` 把续做提示词完整输出给用户；` +
          '在跑的后台子代理产出先落盘并记入 Agents 节。写完后下一轮压缩会正常放行。',
      }),
    )
    process.exit(0)
  }

  if (mode === 'subguard') {
    // PreToolUse：子代理内的工具调用。主会话无 agent_id 由启动器快退，这里只处理子代理。
    const agentId = String(payload.agent_id || '').trim()
    if (!sid || !agentId || CONTEXT_MODE === 'off') process.exit(0)
    const water = subagentWater(payload)
    if (!water) process.exit(0)
    const tier = subagentTier(water)
    if (tier === 'safe') process.exit(0)
    const st = loadState()
    if (!st) process.exit(0)
    const entry = subagentStateOf(st, agentId)
    const pct = water.effectivePct
    const prevPct = Number(entry.percent) || 0
    const prevPeak = Number(entry.peak) || 0
    const prevReminded = String(entry.reminded || '')
    let reminded = prevReminded
    if (prevPeak > 0 && pct < prevPeak - 10) {
      reminded = ''
      entry.denied = false
    }
    entry.peak = Math.max(prevPeak, pct)
    entry.percent = pct
    entry.agent_type = String(payload.agent_type || '')
    entry.updated_at = new Date().toISOString()
    const toolName = String(payload.tool_name || '')
    const baseLog = {
      plugin: 'guardian',
      hook: 'subagent-context',
      event: 'PreToolUse',
      agent_id: clip(agentId, 80),
      agent_type: clip(String(payload.agent_type || ''), 80),
      tool_name: clip(toolName, 40),
      context_percent: pct,
      context_tokens: water.tokens ?? water.compactPreTokens ?? 0,
      context_window_tokens: water.windowTokens,
      context_window_source: water.windowSource,
      ...(water.compacted ? { context_compacted: true } : {}),
    }
    if (tier === 'critical' && CONTEXT_MODE === 'handoff' && isExpansionTool(toolName)) {
      entry.reminded = 'critical'
      if (!entry.denied) {
        entry.denied = true
        logEvent(root, { ...baseLog, action: 'deny' }, payload)
      }
      saveState(st)
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PreToolUse',
            permissionDecision: 'deny',
            permissionDecisionReason: subagentGuidance('critical', water),
          },
        }),
      )
      process.exit(0)
    }
    if ((SUBAGENT_TIER_RANK[tier] || 0) <= (SUBAGENT_TIER_RANK[reminded] || 0)) {
      // 本档已提醒：只落状态（峰值为回落重置服务），不重复注入
      if (reminded !== prevReminded || Math.abs(pct - prevPct) >= 5) saveState(st)
      process.exit(0)
    }
    entry.reminded = tier
    const action = tier === 'warn' ? 'warn' : tier === 'handoff' ? 'converge' : 'critical'
    logEvent(root, { ...baseLog, action }, payload)
    saveState(st)
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          additionalContext: subagentGuidance(tier, water),
        },
      }),
    )
    process.exit(0)
  }

  if (mode === 'subagent') {
    // SubagentStop：子代理整体结束前的兜底。内部 agent（agent_type 空）与拿不到 transcript 的静默跳过。
    const agentId = String(payload.agent_id || '').trim()
    const agentType = String(payload.agent_type || '').trim()
    if (!sid || !agentId || !agentType || CONTEXT_MODE === 'off') process.exit(0)
    if (!payload.agent_transcript_path) process.exit(0)
    const water = subagentWater(payload, SUBAGENT_STOP_SCAN_BYTES)
    if (!water) process.exit(0)
    const tier = subagentTier(water)
    const shouldBlock =
      CONTEXT_MODE === 'handoff' &&
      (tier === 'handoff' || tier === 'critical') &&
      !payload.stop_hook_active
    let action = 'observe'
    if (shouldBlock) action = 'stop-block'
    else if (tier === 'warn') action = 'warn'
    else if (tier === 'handoff' || tier === 'critical')
      action = payload.stop_hook_active ? 'stop-allow' : 'converge'
    logEvent(
      root,
      {
        plugin: 'guardian',
        hook: 'subagent-context',
        event: 'SubagentStop',
        agent_id: clip(agentId, 80),
        agent_type: clip(agentType, 80),
        context_percent: water.effectivePct,
        context_tokens: water.tokens ?? water.compactPreTokens ?? 0,
        context_window_tokens: water.windowTokens,
        context_window_source: water.windowSource,
        ...(water.compacted ? { context_compacted: true } : {}),
        action,
      },
      payload,
    )
    if (shouldBlock) {
      process.stdout.write(JSON.stringify({ decision: 'block', reason: subagentStopReason(water) }))
    }
    process.exit(0)
  }

  if (mode === 'context') {
    if (!sid) process.exit(0)
    const st = loadState()
    if (!st) process.exit(0)
    writeCatchup(st) // Stop 即写接续摘要，不受 CONTEXT_MODE 影响
    if (CONTEXT_MODE === 'off') process.exit(0)
    if (payload.stop_hook_active) process.exit(0) // 已因 stop hook 续跑，不重复注入
    const usage = lastAssistantUsage(payload.transcript_path)
    if (!usage) {
      logEvent(
        root,
        {
          plugin: 'guardian',
          hook: 'context-meter',
          event: 'Stop',
          action: 'no-usage', // transcript 未落 usage（异步写滞后/格式不符）：静默跳过但留痕
        },
        payload,
      )
      process.exit(0)
    }
    const tokens = usage.tokens
    // 分母校准：官方 auto-compact 窗口（CLAUDE_CODE_AUTO_COMPACT_WINDOW）小于名义窗口时按它算，
    // 让 60/70 相对「实际会被压缩的点」而非名义满窗口
    const { windowTokens, windowSource } = contextWindowOf(usage.model)
    const pct = Math.min(100, Math.round((tokens / windowTokens) * 100))
    const prev =
      st.ctx && Number.isFinite(st.ctx.pct)
        ? st.ctx
        : { pct: 0, warned: false, handoff: false, doneHint: false }
    // 本代提醒额度：水位回落 >10 点重置（与可配置压缩线解耦，防跨档抖动重复提醒）
    if (pct < prev.pct - 10) {
      prev.warned = false
      prev.compactBlocked = false
    }
    const activeList = activeHandoffs()
    const hasActive = activeList.length > 0
    const sh = handoffSh()
    let action = 'observe'
    let text = ''
    if (CONTEXT_MODE === 'handoff' && pct >= CONTEXT_HANDOFF) {
      // 70% 硬门：无 active 交接则每轮拦到写完为止（同轮由 stop_hook_active 挡重复，官方 8 次上限兜底）
      if (!hasActive) {
        action = 'handoff'
        const pluginRoot = String(process.env.CLAUDE_PLUGIN_ROOT || '').trim()
        const template = pluginRoot
          ? join(pluginRoot, 'references', 'handoff-template.md')
          : 'guardian:handoff-template'
        const bg = backgroundTaskNames(payload.background_tasks)
        const bgLine =
          bg.length > 0
            ? `1) 先收割后台子代理（${bg.join('、')}）：把已完成/在跑的产出落盘，记入交接 Agents 节；\n`
            : `1) 有后台子代理在跑的先收割产出落盘，记入交接 Agents 节；\n`
        text =
          `上下文约 ${pct}%（${tokens} / ${windowTokens} tokens），本轮不能空手结束：\n` +
          bgLine +
          `2) 跑 \`${sh} new <slug>\` 在 .claude/handoff/ 建骨架（status: draft），按 ${template} 各节补全正文（User ask 保留原话；What is ruled out / Next move / Do not 必填）；\n` +
          `3) 跑 \`${sh} validate <交接文件>\`（通过自动置 active）；再跑 \`${sh} prompt <交接文件>\`，把 stdout 原样放进代码块给用户（新会话可直接粘贴），并附交接文件路径；用户明确要求「直接拉起」时才 \`spawn\`（不要自动拉起后继会话）。\n` +
          `当前步收尾后立即做交接，交接写完再结束本轮。`
      } else {
        action = 'handoff-hold' // 已有 active 交接：放行
        if (!prev.doneHint) {
          prev.doneHint = true
          text =
            `已有 active 交接（.claude/handoff/${activeList[0].name}）：任务若已完成，把它的 status 改为 done；` +
            `仍需续做跑 \`${sh} new <slug>\` 写新一代。`
        }
      }
    } else if (pct >= CONTEXT_WARN && !prev.warned) {
      prev.warned = true
      action = 'warn'
      const sessHint =
        sid && !process.env.GUARDIAN_LOG_DIR
          ? `本会话 ${sid.slice(0, 8)}，流水在 .claude/logs/hook/sessions/${basename(sessionDirOf(root, sid))}/。`
          : ''
      text =
        `上下文水位：约 ${pct}%（${tokens} / ${windowTokens} tokens）。` +
        `到 ${CONTEXT_HANDOFF}% 未写交接会被要求先交接，先把关键结论落盘。${sessHint}`
      if (hasActive && !prev.doneHint) {
        prev.doneHint = true
        text += `\n已有 active 交接（.claude/handoff/${activeList[0].name}）：任务若已完成，把它的 status 改为 done。`
      }
    } else if (!hasActive) {
      prev.doneHint = false
    }
    prev.pct = pct
    prev.model = usage.model
    prev.window = windowTokens
    prev.windowSource = windowSource
    st.ctx = prev
    logEvent(
      root,
      {
        plugin: 'guardian',
        hook: 'context-meter',
        event: 'Stop',
        context_tokens: tokens,
        model: usage.model,
        context_window_tokens: windowTokens,
        context_window_source: windowSource,
        context_percent: pct,
        action,
      },
      payload,
    )
    saveState(st)
    if (text) stopFeedback(text)
    process.exit(0)
  }

  process.exit(0) // 未知 mode 静默放行
} catch (err) {
  logError(root, `guardian.mjs ${mode}`, err, payload)
  process.exit(0) // 引擎异常一律静默放行（失败静默红线）
}
