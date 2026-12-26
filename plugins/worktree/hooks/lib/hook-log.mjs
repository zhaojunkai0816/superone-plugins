// hook-log.mjs —— hook 观测日志库 + 跨进程状态锁（worktree 插件，零依赖）。
//
// 职责：项目级 `.claude/logs/hook/` 的 JSONL 追加写——会话流水 + worktree-hook-errors.jsonl 异常留痕；
// 流水按「会话 × 生产者」聚合（sessions/<YYYYMMDDHHMMSS>/<plugin>.jsonl），每行带 plugin/hook/session_id 字段区分；
// 日志文本保留原文（只压缩空白与截断），失败签名分组另做归一化；size 轮转（>5MB 原子改名 .1 保留 1 代）、
// 开关与目录重定向；跨进程短锁（acquireLock / releaseLock / withLock）串行化同一状态文件的读-改-写。
// 红线：本库任何异常一律静默吞掉（fail-open），调用方 hook 不因日志失败受影响；
// WORKTREE_LOG=off 全关。日志目录 gitignore，目录 700、文件 600（本地可读，不外泄）。
// 边界：其他插件不复制本库——写日志走 `nexusops-host`（lint / commit / signal 内置日志写入）。
import {
  appendFileSync,
  closeSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { describeEvent } from './log-labels.mjs'

const ROTATE_BYTES = 5 * 1024 * 1024
// 跨进程短锁：临界区只做一次读-改-写（毫秒级），持有超过 1s 视为进程异常退出遗留。
const LOCK_STALE_MS = 1000
const LOCK_POLL_MS = 5

// ── 失败签名归一化（仅用于分组去重，不用于日志展示；顺序敏感：先剥引号串再匹配路径）──
const SIG_HEX = /\b[0-9a-fA-F]{8,}\b/g
const SIG_HOST = /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g
const SIG_QUOTED = /'[^']*'|"[^"]*"/g
const SIG_PATH = /(?<![\w])[.~]?[\w.-]*(?:\/[\w.-]+)+\/?|(?:[\w-]+\.[A-Za-z0-9]{1,5})\b/g
const SIG_NUM = /\b\d+(?:\.\d+)?\b/g

/**
 * 失败签名归一化：把易变片段（hex / 主机端口 / 引号串 / 路径 / 数字）折叠为占位符，
 * 让「同一操作换皮重试」落到同一计数键。只用于 state 的分组键，日志里写原文。
 * @param {string|undefined} text - 待归一化原文（nullish 按空串处理）。
 * @param {number} [cap=500] - 截断上限（字符数）。
 * @returns {string} 归一化后的签名键，超 cap 截断尾加省略号。
 */
export function normalizeFailureSignature(text, cap = 500) {
  let t = String(text ?? '')
  t = t.replace(SIG_HEX, '<id>').replace(SIG_HOST, '<host>').replace(SIG_QUOTED, '<s>')
  t = t.replace(SIG_PATH, '<path>').replace(SIG_NUM, '<n>')
  t = t.replace(/\s+/g, ' ').trim()
  return t.length > cap ? `${t.slice(0, cap)}…` : t
}

/**
 * 日志文本裁剪：只压缩空白与截断，保留原文（路径、数字、命令原样落盘）。
 * @param {string|undefined} text - 原文（nullish 按空串处理）。
 * @param {number} [cap=500] - 截断上限（字符数）。
 * @returns {string} 单行文本，超 cap 截断尾加省略号。
 */
export function clip(text, cap = 500) {
  const t = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
  return t.length > cap ? `${t.slice(0, cap)}…` : t
}

/**
 * hook 执行根目录：payload cwd > 宿主注入变量 > 当前目录（与各适配器 cwdOf() 同链）。
 * @param {object} payload - hook stdin JSON。
 * @returns {string} 项目根绝对路径。
 */
export function rootDirOf(payload) {
  return payload?.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd()
}

const _rootCache = new Map()

/**
 * 项目根：沿 dir 上溯到 git 仓库根，避免子目录 cwd 把 `.claude/logs` 散落到子目录；非 git 仓库 / git 缺失回退 dir。
 * 结果按 dir 记忆（单进程内多次调用只探一次 git）。
 * @param {string} dir - 候选根目录。
 * @returns {string} 项目根绝对路径。
 */
function projectRoot(dir) {
  if (!dir) return process.cwd()
  if (_rootCache.has(dir)) return _rootCache.get(dir)
  let root = dir
  try {
    const r = spawnSync('git', ['-C', dir, 'rev-parse', '--show-toplevel'], {
      encoding: 'utf8',
      timeout: 2000,
    })
    const top = String(r.stdout || '').trim()
    if (r.status === 0 && top) root = top
  } catch {
    // 非 git 仓库 / git 缺失：保持 dir
  }
  _rootCache.set(dir, root)
  return root
}

/**
 * 日志根：WORKTREE_LOG_DIR 覆盖（测试 hermetic / 用户重定向）> 项目根 .claude/logs/hook。
 * @param {string} rootDir - hook 执行根目录（rootDirOf() 结果）。
 * @returns {string} 日志目录绝对路径。
 */
export function resolveLogDir(rootDir) {
  const override = String(process.env.WORKTREE_LOG_DIR || '').trim()
  return override || join(projectRoot(rootDir), '.claude', 'logs', 'hook')
}

function logEnabled() {
  return (
    String(process.env.WORKTREE_LOG || 'on')
      .trim()
      .toLowerCase() !== 'off'
  )
}

/** 本地可读时间 YYYY-MM-DDTHH:mm:ss+HH:MM（带时区偏移，跨机器可对齐、字典序可排序）。 */
function formatTs() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  const offset = -d.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  const abs = Math.abs(offset)
  return (
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
    `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  )
}

/** 本地时间戳 YYYYMMDDHHMMSS（会话目录名，日期与时间不加分隔，精确到秒保证同日多会话按名可排序）。 */
function localStamp() {
  const d = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  return (
    `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}` +
    `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  )
}

/**
 * 会话产物目录：sessions/<YYYYMMDDHHMMSS>-<session_id>（时间戳到秒在前、完整会话标识在后，同名可
 * 排序且一眼认出归属）。归属按内容认领：目录内状态或流水的 session_id 与当前会话一致即复用（并行
 * hook 跨进程同会话必落同一目录）；已存在同名后缀目录（内容尚未落盘）优先复用，避免同会话生多目录。
 * 只算路径不建目录，落盘由 appendJsonl / writeJsonAtomic 各自 mkdir。
 * @param {string} rootDir - hook 执行根目录。
 * @param {string} sid - 会话标识（sidOf 结果或完整 session_id）。
 * @returns {string} 会话目录绝对路径。
 */
/** 进程内已裁定的会话目录（一次 hook 进程只裁定一次，同进程内状态/流水必落同一目录）。 */
const _sessionDirMemo = new Map()

export function sessionDirOf(rootDir, sid) {
  const sidClean = String(sid || '').replace(/[^A-Za-z0-9-]/g, '')
  const sidKey = sidClean || 'unknown'
  const sessions = join(resolveLogDir(rootDir), 'sessions')
  const memoKey = `${sessions}|${sidClean}`
  const memoed = _sessionDirMemo.get(memoKey)
  if (memoed) return memoed
  let names = []
  try {
    names = readdirSync(sessions, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort()
      .reverse()
  } catch {
    /* sessions 不存在（首写）：直接用当前时间戳 + 完整会话标识 */
  }
  const needle = `"session_id":"${sidClean}"`
  let picked = null
  for (const name of names) {
    const d = join(sessions, name)
    if (dirOwnedBy(d, sidClean, needle)) {
      picked = d
      break
    }
  }
  if (!picked && sidClean) {
    // 已有目录名以本会话 id 结尾（内容尚未落盘的同会话目录）：直接复用，免同会话生多目录
    const hit = names.find((name) => name.endsWith(`-${sidClean}`))
    if (hit) picked = join(sessions, hit)
  }
  if (!picked) {
    picked = join(sessions, `${localStamp()}-${sidKey}`)
  }
  _sessionDirMemo.set(memoKey, picked)
  return picked
}

/** 目录归属判定：状态文件的 session_id 或流水行内的 session_id 与当前会话一致（guardian / worktree 共用会话目录）。 */
function dirOwnedBy(dir, sidClean, needle) {
  if (!sidClean) return false
  for (const stateName of ['guardian-state.json', 'worktree-state.json']) {
    try {
      const st = readJsonAtomic(join(dir, stateName))
      if (st) return String(st.session_id || '') === sidClean
    } catch {
      /* 无状态文件：继续看其他来源 */
    }
  }
  try {
    const names = readdirSync(dir)
    for (const stream of ['guardian.jsonl', 'worktree.jsonl']) {
      if (!names.includes(stream)) continue
      const buf = readFileSync(join(dir, stream))
      const tail = buf.length > 8192 ? buf.slice(-8192).toString('utf8') : buf.toString('utf8')
      if (tail.includes(needle)) return true
    }
    return false
  } catch {
    return false
  }
}

function appendJsonl(dir, name, obj) {
  try {
    const file = join(dir, name)
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    try {
      if (statSync(file).size > ROTATE_BYTES) renameSync(file, `${file}.1`)
    } catch {
      /* 首写不存在 → 直接追加 */
    }
    appendFileSync(file, `${JSON.stringify({ timestamp: formatTs(), ...obj })}\n`, {
      mode: 0o600,
    })
  } catch {
    /* 日志失败不影响 hook（fail-open 红线） */
  }
}

/**
 * 会话标识（按会话分文件的文件名键）：payload 的 session_id 优先，缺失记 unknown。
 * @param {object} [payload] - hook stdin JSON。
 * @param {object} [entry] - 日志条目（可自带 sid 兜底）。
 * @returns {string} 只含 [A-Za-z0-9-] 的会话标识，最长 64。
 */
function sidOf(payload, entry) {
  const raw = String(
    payload?.session_id || payload?.sessionId || entry?.session_id || entry?.sid || '',
  )
    .replace(/[^A-Za-z0-9-]/g, '')
    .slice(0, 64)
  return raw || 'unknown'
}

/** 文件名段归一化（plugin / hook 名只留安全字符）。 */
function filePart(value) {
  const raw = String(value || '')
    .replace(/[^A-Za-z0-9._-]/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return raw || 'unknown'
}

/**
 * 会话流水一行（写 sessions/<YYYYMMDDHHMMSS>-<session_id>/<plugin>.jsonl 聚合流水；调用方给摘要字段，禁止塞全文输出。
 * 同生产者所有 hook 事件进同一文件，行内 hook 字段区分）。
 * @param {string} rootDir - hook 执行根目录。
 * @param {object} entry - 摘要字段对象（逐字段原样落 JSONL）。
 * @param {object} [payload] - hook stdin JSON（用于取 session_id；缺失记 unknown）。
 * @returns {void}
 */
export function logEvent(rootDir, entry, payload) {
  if (!logEnabled()) return
  const session_id = sidOf(payload, entry)
  const summary = entry.summary || describeEvent(entry)
  appendJsonl(sessionDirOf(rootDir, session_id), `${filePart(entry.plugin)}.jsonl`, {
    session_id,
    ...entry,
    ...(summary ? { summary } : {}),
  })
}

/**
 * 异常留痕一行（fail-open 吞掉的异常在此留痕；测试以 worktree-hook-errors.jsonl 增量为元检查目标）。
 * @param {string} rootDir - hook 执行根目录。
 * @param {string} source - 异常发生位置标识（适配器/函数名）。
 * @param {Error|string} err - 异常对象或文本（原文落盘，只截断）。
 * @param {object} [payload] - hook stdin JSON（用于取 session_id）。
 * @returns {void}
 */
export function logError(rootDir, source, err, payload) {
  if (!logEnabled()) return
  appendJsonl(resolveLogDir(rootDir), 'worktree-hook-errors.jsonl', {
    session_id: sidOf(payload),
    error_source: source,
    error_message: clip(String(err?.stack || err?.message || err), 500),
  })
}

/**
 * 原子读 JSON（不存在/损坏返回 null，调用方自兜底）。
 * @param {string} file - JSON 文件路径。
 * @returns {object|null} 解析结果；文件缺失或损坏返回 null。
 */
export function readJsonAtomic(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/**
 * 原子写 JSON（tmp + rename，防并行 hook 写出半个文件）。失败静默。
 * tmp 名带 pid 与随机段：并行 hook 写同一目标时不能共用固定 `<file>.tmp`，
 * 否则先 rename 的一方读到的是对方的半截内容、后 rename 的 ENOENT。
 * @param {string} file - 目标文件路径。
 * @param {object} obj - 可 JSON 序列化对象。
 * @returns {boolean} 写成功 true；任何失败 false。
 */
export function writeJsonAtomic(file, obj) {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  try {
    mkdirSync(join(file, '..'), { recursive: true, mode: 0o700 })
    writeFileSync(tmp, JSON.stringify(obj), { mode: 0o600 })
    renameSync(tmp, file)
    return true
  } catch {
    try {
      unlinkSync(tmp)
    } catch {
      /* tmp 可能未创建或已被清理 */
    }
    return false
  }
}

/** 同步短睡（锁轮询用）。SharedArrayBuffer 不可用时退化为立即重试。 */
function sleepSync(ms) {
  try {
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
  } catch {
    /* 极端环境不支持 Atomics.wait：跳过等待，下一轮重试 */
  }
}

/**
 * 尝试在 timeoutMs 内获取排他锁（O_EXCL 原子创建；mtime 超过 1s 的陈旧锁自动清理）。
 * 只试一次并立即返回用 timeoutMs=0。
 * @param {string} lockPath - 锁文件路径。
 * @param {number} [timeoutMs=200] - 最长等待毫秒数。
 * @returns {number|null} 成功返回锁文件描述符；超时或不可用返回 null。
 */
export function acquireLock(lockPath, timeoutMs = 200) {
  try {
    mkdirSync(dirname(lockPath), { recursive: true })
  } catch {
    return null
  }
  const deadline = Date.now() + Math.max(0, timeoutMs)
  for (;;) {
    try {
      return openSync(lockPath, 'wx')
    } catch (err) {
      if (err?.code !== 'EEXIST') return null
      let stale
      try {
        stale = Date.now() - statSync(lockPath).mtimeMs > LOCK_STALE_MS
      } catch {
        continue // 锁刚被持有方释放，立即重试
      }
      if (stale) {
        try {
          unlinkSync(lockPath)
        } catch {
          /* 其他进程已抢先清理 */
        }
        continue
      }
      if (Date.now() >= deadline) return null
      sleepSync(LOCK_POLL_MS)
    }
  }
}

/**
 * 释放锁（关闭 fd 并删除锁文件；任何失败静默）。
 * @param {number|null} fd - acquireLock 的返回值；null 时不做任何事。
 * @param {string} lockPath - 锁文件路径。
 * @returns {void}
 */
export function releaseLock(fd, lockPath) {
  if (fd === null || fd === undefined) return
  try {
    closeSync(fd)
  } catch {
    /* 关闭失败不阻断清理 */
  }
  try {
    unlinkSync(lockPath)
  } catch {
    /* 已被其他进程清理 */
  }
}

/**
 * 在跨进程短锁内对同一目标文件执行读-改-写。
 * 拿不到锁时仍执行临界区（fail-open，绝不阻塞 hook），通过 acquired 让调用方决定是否留痕。
 * @param {string} file - 被保护的目标文件路径（锁文件为 `<file>.lock`）。
 * @param {() => void} fn - 临界区动作（通常 load → mutate → writeJsonAtomic）。
 * @param {number} [timeoutMs=200] - 等锁上限毫秒数。
 * @returns {{acquired: boolean}} 是否在锁内执行。
 */
export function withLock(file, fn, timeoutMs = 200) {
  const lockPath = `${file}.lock`
  const fd = acquireLock(lockPath, timeoutMs)
  try {
    fn()
  } finally {
    releaseLock(fd, lockPath)
  }
  return { acquired: fd !== null }
}
