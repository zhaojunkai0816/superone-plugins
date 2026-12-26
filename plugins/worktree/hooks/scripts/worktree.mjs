#!/usr/bin/env node
// worktree.mjs —— 工作空间隔离与并发写门引擎。
//
//   prewrite (PreToolUse Edit|Write)   写前检查：主工作区写门——项目显式设 WORKTREE_MAIN_CHECKOUT_MODE=deny 时，
//                                     主检出写项目内文件直接拦，指路先派生 worktree（默认 off；gitignore 路径与 linked worktree 放行）；
//                                     非 git 项目回落并发改动硬门（其他会话窗口内写过文件 → deny 逼转 worktree）；
//                                     交付/规格工作空间先过租约闸门（他人持有 → 提醒或 deny，过期接管 fence+1）；
//                                     同时记会话改动文件与跨会话改动流（并发检测数据源）
//   postok  (PostToolUse Bash 成功)    Bash 改动的文件并入会话改动记录（并发检测数据源）
//   prompt  (UserPromptSubmit)        人介入 → 并发会话知情确认（并发门 deny 的重新授权出口）
//   session (SessionStart)            清理过期产物；source=compact 注入改动状态摘要
//
// 状态与日志落 <项目根>/.claude/logs/hook/（gitignore；WORKTREE_LOG_DIR 可重定向；WORKTREE_LOG=off 全关）。
// 红线：引擎自身任何异常静默 exit 0（失败静默）；命中规则的提醒/拦截是 hook 在正常工作。
// 用法：node worktree.mjs prewrite|postok|prompt|session（由 hooks 启动器调用）。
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
// 工作空间租约：他人持有时 remind（默认，放行 + 提醒）/ deny / off；TTL 内持有人续租。
const LEASE_TTL_MS = intEnv('WORKTREE_LEASE_TTL', 30) * 60 * 1000
const LEASE_MODE = (() => {
  const m = String(process.env.WORKTREE_LEASE_MODE || 'remind')
    .trim()
    .toLowerCase()
  return m === 'deny' || m === 'off' ? m : 'remind'
})()
// 并发改动硬门：其他会话窗口内有活动（hook 留痕或文件改动流）时拦写入，逼转独立 worktree；
// deny（默认，拦到转 worktree 或用户回消息确认）/ remind（只提醒）/ off。
// 窗口取宽松值即可：误报的代价只是白开一棵 worktree，漏检才是害（WORKTREE_ACTIVE_MIN）。
const CONCURRENT_WINDOW_MS = intEnv('WORKTREE_ACTIVE_MIN', 10) * 60 * 1000
const CONCURRENCY_MODE = (() => {
  const m = String(process.env.WORKTREE_CONCURRENCY_MODE || 'deny')
    .trim()
    .toLowerCase()
  return m === 'remind' || m === 'off' ? m : 'deny'
})()
// 主工作区写门：主检出是集成检出，不承载写操作，写项目内文件前先派生 worktree。
// 默认 off——全局安装的 worktree 不替其他项目做「主工作区不可写」的决策；项目在
// 项目在 nexusops.env 里显式设 WORKTREE_MAIN_CHECKOUT_MODE=deny 才拦。off / deny。
// gitignore 覆盖的协作产物（.claude/logs、.claude/todo 等）不触发；linked worktree 内放行。
const MAIN_CHECKOUT_MODE = (() => {
  const m = String(process.env.WORKTREE_MAIN_CHECKOUT_MODE || 'off')
    .trim()
    .toLowerCase()
  return m === 'deny' ? m : 'off'
})()
/** 日志根（WORKTREE_LOG_DIR 可重定向，测试与诊断用）。 */
function logDir() {
  return resolveLogDir(root)
}

/** 会话状态文件路径：sessions/<YYYYMMDDHHMMSS>/worktree-state.json；无 sid 返回 null（无键不守卫，静默放行）。 */
function stateFile() {
  if (!sid) return null
  return join(sessionDirOf(root, sid), 'worktree-state.json')
}

/** 跨会话文件改动流：每次改动追加一行，写冲突检测读 10 分钟窗口。 */
function fileChangesFile() {
  return join(logDir(), 'worktree-file-changes.jsonl')
}

function loadState() {
  const file = stateFile()
  if (!file) return null
  const st = readJsonAtomic(file)
  const updatedAt = st?.updated_at || st?.updatedAt || ''
  if (!updatedAt || Date.now() - Date.parse(updatedAt) > STATE_TTL_MS) {
    return {
      file,
      changedFiles: [],
      ackedSessions: [],
      remindedSessions: [],
    } // 超 TTL 视为新会话（隔天续跑不继承并发确认表）
  }
  return {
    file,
    changedFiles: st.changed_files || st.changedFiles || [],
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
  }
}

function saveState(st) {
  if (!st?.file) return
  writeJsonAtomic(st.file, {
    updated_at: new Date().toISOString(),
    session_id: sid,
    changed_files: st.changedFiles || [],
    concurrency_acked_sessions: st.ackedSessions || [],
    concurrency_reminded_sessions: st.remindedSessions || [],
  })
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
 * ① 各会话 state 文件在并发窗口内更新过（hook 触发持续刷新 updated_at）：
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
    for (const stateName of ['guardian-state.json', 'worktree-state.json']) {
      const st = readJsonAtomic(join(logDir(), 'sessions', name, stateName))
      const at = Date.parse(String(st?.updated_at || ''))
      const other = String(st?.session_id || '')
      if (!other || other === sid || !Number.isFinite(at) || now - at > CONCURRENT_WINDOW_MS) continue
      seen(other, at, false)
    }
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

/** 输出 additionalContext（PostToolUseFailure / SessionStart(compact) 两边协议同形，exit 0 交付）。 */
function ctx(event, text) {
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } }),
  )
  process.exit(0)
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

/**
 * 工作空间租约闸门：他人持有时按 WORKTREE_LEASE_MODE 提醒或拒绝。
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
        plugin: 'worktree',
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
    : 'plugins/worktree/scripts/lease.sh'
  const text =
    `这个工作空间正由另一个会话写入（${out.lease.by}，最近写入 ${fmtStamp(out.lease.renewed)}）。\n` +
    `同时改会互相覆盖：等对方收尾后再写；若那个会话已经结束，运行 \`bash "${leaseScript}" release ${key}\` 接管（租约 ${Math.round(LEASE_TTL_MS / 60000)} 分钟后自动过期）。`
  logEvent(
    root,
    {
      plugin: 'worktree',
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

// ── 事件校验与状态锁 ────────────────────────────────────────────────────────
// 每个 subcommand 只允许来自一个宿主事件：hooks.json 错配或事件改名时静默丢弃并留痕，
// 避免把一种生命周期当成另一种（例如 PostToolUse 误挂到 failure 子命令）。
const MODE_EVENTS = {
  prewrite: 'PreToolUse',
  postok: 'PostToolUse',
  prompt: 'UserPromptSubmit',
  session: 'SessionStart',
}
// 需要读-改-写会话状态的 mode：进程存活期间持锁，退出时（含 process.exit）释放。
const STATE_LOCK_MODES = new Set(['prewrite', 'postok', 'prompt'])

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
        plugin: 'worktree',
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
    if (added > 0) {
      logEvent(
        root,
        {
          plugin: 'worktree',
          hook: 'file-changes',
          event: 'PostToolUse',
          added_file_count: added,
          total_changed_files: st.changedFiles.length,
          action: 'add',
        },
        payload,
      )
      saveState(st)
    }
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
          plugin: 'worktree',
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
    // 交付/规格工作空间租约：他人持有且未过期时按 WORKTREE_LEASE_MODE 提醒或拒绝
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
          plugin: 'worktree',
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
            plugin: 'worktree',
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
              plugin: 'worktree',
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
    // 并发确认：人回消息 = 对此刻在场的并发会话知情放行（并发门 deny 文案承诺的重新授权出口）。
    // 只放行已确认的源；新会话出现仍会触发新的拦截。
    const ackedBefore = st.ackedSessions.length
    if (CONCURRENCY_MODE !== 'off') {
      for (const c of detectConcurrentSessions([])) {
        if (!st.ackedSessions.includes(c.sid)) st.ackedSessions.push(c.sid)
      }
      if (st.ackedSessions.length > 20) st.ackedSessions = st.ackedSessions.slice(-20)
    }
    if (st.ackedSessions.length !== ackedBefore) saveState(st)
    process.exit(0)
  }

  if (mode === 'session') {
    // 旧布局一次性迁移：接续摘要与本会话守卫状态搬新位（读端另有兜底，搬迁只为清干净旧文件）
    try {
      const legacyDir = join(logDir(), 'state')
      const oldLeases = join(legacyDir, 'leases.json')
      const newLeases = join(logDir(), 'worktree-lease-state.json')
      if (!existsSync(newLeases) && existsSync(oldLeases)) renameSync(oldLeases, newLeases)
    } catch {
      /* 迁移失败静默 */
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
      for (const name of ['worktree-hook-errors.jsonl.1', 'errors.jsonl.1']) {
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
      const st = loadState()
      if (st && st.changedFiles.length > 0) {
        sessionParts.push(`上下文压缩前保留的状态：会话改动 ${st.changedFiles.length} 文件。`)
      }
    }
    if (sessionParts.length > 0) ctx('SessionStart', sessionParts.join('\n\n'))
    process.exit(0)
  }

  process.exit(0) // 未知 mode 静默放行
} catch (err) {
  logError(root, `worktree.mjs ${mode}`, err, payload)
  process.exit(0) // 引擎异常一律静默放行（失败静默红线）
}
