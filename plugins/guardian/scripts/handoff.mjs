#!/usr/bin/env node
// handoff.mjs —— 自交接结构门禁与显式拉起（guardian；Node 零依赖，CLI 由 handoff.sh 启动）。
//
// 定位：交接 = 一篇结构化笔记 + 结构门禁；手动续接，不记账认领、不维护代数链。
// 单一活跃槽：同一目录至多一份 status=active；新交接校验/激活通过时自动收口其它 active。
//
// 子命令：
//   new <slug> [--delivery <id>]   生成 draft 骨架（frontmatter 只写 status/from/delivery，正文待补）
//   validate <file>                结构门禁；draft 通过自动置 active 并收口其它 active；其它状态只校验
//   activate <file>                持锁把任意交接恢复为 active（回退 / 解 blocked），并收口其它 active
//   prompt <file>                  结构门禁 + 要求 active，输出新会话可直接粘贴的续做提示词
//   spawn <file>                   仅用户显式调用：结构门禁 + active 后手动拉起 claude -p 续做
//   status [dir]                   列出交接文件 / status / from / delivery
//
// 门禁范围：只查文件名、status、delivery 目标、User ask 与三个必填节（存在且非骨架占位符）。
// validate 通过不代表内容质量可执行；语义质量靠写交接者与接手会话判断。
// 结构校验与状态改写在 .claude/handoff/.lock 内完成（取锁失败 fail-closed，exit 2）。
// 配置（nexusops.env，启动器已注入）：HANDOFF_MAX_BUDGET_USD / HANDOFF_PERMISSION_MODE / HANDOFF_CLAUDE_BIN。
// 退出码：0 成功；2 校验不过 / 状态不符 / 锁超时；1 意外异常。
import { spawn } from 'node:child_process'
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { acquireLock, releaseLock } from '../hooks/lib/hook-log.mjs'

const STATUSES = new Set(['draft', 'active', 'blocked', 'done', 'superseded'])
const REQUIRED_SECTIONS = ['What is ruled out', 'Next move', 'Do not']
const HANDOFF_NAME = /^handoff[\w.-]*\.md$/i
const STAMPED_NAME = /^handoff-\d{14}-.+\.md$/
const PLACEHOLDER_RE = /^\s*-?\s*待填([:：]|$)/
const DELIVERY_RE = /^[A-Za-z0-9._-]+$/
// 取锁等待须小于 hook-log 的陈旧锁阈值（LOCK_STALE_MS=1000）：拿不到即 fail-closed，不抢陈旧判定。
const LOCK_TIMEOUT_MS = 500

function envStr(name, fallback = '') {
  return String(process.env[name] ?? '').trim() || fallback
}

function projectRoot() {
  return process.env.CLAUDE_PROJECT_DIR || process.cwd()
}

/** 交接目录（统一落点 .claude/handoff/）。 */
function handoffDir(root = projectRoot()) {
  return join(root, '.claude', 'handoff')
}

/** 解析 `---` 包裹的 frontmatter（只支持标量 key: value）。 */
function parseFrontmatter(file) {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch {
    return null
  }
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!m) return null
  const meta = {}
  for (const line of m[1].split(/\r?\n/)) {
    const mm = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/)
    if (mm)
      meta[mm[1]] = mm[2]
        .trim()
        .replace(/^"(.*)"$/, '$1')
        .replace(/^'(.*)'$/, '$1')
  }
  return { meta, body: text.slice(m[0].length), text }
}

/** 改 frontmatter 标量字段（保留其它字段与正文）；值为 null 时删除该字段。 */
function setMetaFields(text, updates) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!m) return null
  const lines = m[1].split(/\r?\n/)
  for (const [key, value] of Object.entries(updates)) {
    const idx = lines.findIndex((l) => new RegExp(`^${key}\\s*:`).test(l))
    if (value === null) {
      if (idx >= 0) lines.splice(idx, 1)
    } else if (idx >= 0) {
      lines[idx] = `${key}: ${value}`
    } else {
      lines.push(`${key}: ${value}`)
    }
  }
  return `---\n${lines.join('\n')}\n---\n${text.slice(m[0].length)}`
}

/** 在 .claude/handoff/.lock 内执行临界区；拿不到锁返回 { locked: false }（fail-closed）。 */
function withLock(fn) {
  const dir = handoffDir()
  mkdirSync(dir, { recursive: true })
  const lockPath = join(dir, '.lock')
  const fd = acquireLock(lockPath, LOCK_TIMEOUT_MS)
  if (fd === null) return { locked: false }
  try {
    return { locked: true, value: fn() }
  } finally {
    releaseLock(fd, lockPath)
  }
}

/** 扫描目录内全部交接（排除自身），按文件名升序。 */
function scanHandoffs(workspace, selfAbs = '') {
  let names
  try {
    names = readdirSync(workspace)
  } catch {
    return []
  }
  const items = []
  for (const name of names) {
    if (!HANDOFF_NAME.test(name)) continue
    const file = join(workspace, name)
    if (selfAbs && resolve(file) === resolve(selfAbs)) continue
    const parsed = parseFrontmatter(file)
    if (!parsed) continue
    items.push({ file, name, meta: parsed.meta })
  }
  return items.sort((a, b) => a.name.localeCompare(b.name))
}

function isPlaceholderLine(line) {
  return PLACEHOLDER_RE.test(String(line).trim())
}

/** 按 `## 标题` 切分正文；同名标题取首次出现。 */
function sectionsOf(body) {
  const sections = new Map()
  let cur = null
  for (const line of body.split(/\r?\n/)) {
    const m = line.match(/^##\s+(.+?)\s*$/)
    if (m) {
      cur = m[1].trim()
      if (!sections.has(cur)) sections.set(cur, [])
      continue
    }
    if (cur) sections.get(cur).push(line)
  }
  return sections
}

/** 取 User ask (verbatim) 段内容（标签行 + 续行直到下一个标题或 Stopped by / Budget used）。 */
function userAskLines(bodyLines) {
  const idx = bodyLines.findIndex((l) => /^User ask \(verbatim\)/.test(l.trim()))
  if (idx < 0) return null
  const out = []
  const first = bodyLines[idx].replace(/^User ask \(verbatim\)\s*[:：]?\s*/, '')
  out.push(first)
  for (let i = idx + 1; i < bodyLines.length; i += 1) {
    const line = bodyLines[i]
    if (/^##\s+/.test(line)) break
    if (/^(Stopped by|Budget used)\b/.test(line.trim())) break
    out.push(line)
  }
  return out
}

/**
 * 结构门禁：文件名、frontmatter status、delivery 目标、User ask 与三个必填节。
 * @param {string} abs - 交接文件绝对路径。
 * @returns {{ok: boolean, errors: string[], meta?: Record<string,string>, body?: string, text?: string}} 检查结果。
 */
function checkStructure(abs) {
  const errors = []
  if (!existsSync(abs)) return { ok: false, errors: [`文件不存在：${abs}`] }
  if (!STAMPED_NAME.test(basename(abs)))
    errors.push('文件名须为 handoff-<yyyyMMddHHmmss>-<slug>.md（时间戳前缀保证目录字典序即时间序）')
  const parsed = parseFrontmatter(abs)
  if (!parsed) return { ok: false, errors: [...errors, '缺少 frontmatter（--- … ---）'] }
  const meta = parsed.meta
  const status = String(meta.status ?? '').trim()
  if (!status) errors.push('frontmatter 缺 status')
  else if (!STATUSES.has(status))
    errors.push(`status 须为 draft / active / blocked / done / superseded（现 ${status}）`)
  const delivery = String(meta.delivery ?? 'none').trim() || 'none'
  if (delivery !== 'none') {
    if (!DELIVERY_RE.test(delivery)) errors.push(`delivery 须为安全路径段或 none（现 ${delivery}）`)
    else if (!existsSync(join(projectRoot(), '.claude', 'delivery', delivery)))
      errors.push(`delivery 指向的交付目录不存在：.claude/delivery/${delivery}（改 id 或写 none）`)
  }
  const bodyLines = parsed.body.split(/\r?\n/)
  const ask = userAskLines(bodyLines)
  if (ask === null) {
    errors.push('正文缺「User ask (verbatim)」')
  } else {
    const content = ask.map((l) => l.trim()).filter(Boolean)
    if (content.length === 0) errors.push('「User ask (verbatim)」为空')
    else if (content.some(isPlaceholderLine))
      errors.push('「User ask (verbatim)」仍是骨架占位（待填）')
  }
  const sections = sectionsOf(parsed.body)
  for (const name of REQUIRED_SECTIONS) {
    if (!sections.has(name)) {
      errors.push(`正文缺「${name}」节`)
      continue
    }
    const content = sections
      .get(name)
      .map((l) => l.trim())
      .filter(Boolean)
    if (content.length === 0) errors.push(`「${name}」节为空`)
    else if (content.some(isPlaceholderLine)) errors.push(`「${name}」节仍是骨架占位（待填）`)
  }
  return { ok: errors.length === 0, errors, meta, body: parsed.body, text: parsed.text }
}

/**
 * 激活目标并收口其它 active（调用方必须持锁）。
 * 写序：先全部写临时文件，再先 rename 被收口者、最后 rename 目标自己 ——
 * 任一步崩溃最坏只剩「0 个 active、目标仍 draft」，重跑 validate/activate 即收敛，绝不出现 2 个 active。
 * @param {string} abs - 目标交接文件绝对路径。
 * @param {{text: string}} checked - checkStructure 通过的结果（含原文）。
 * @returns {{ok: boolean, error?: string, superseded: string[]}} 结果与被收口的文件名。
 */
function applyActivation(abs, checked) {
  const base = basename(abs)
  const others = scanHandoffs(dirname(abs), abs).filter(
    (it) => String(it.meta.status ?? '').trim() === 'active',
  )
  const plans = []
  for (const it of others) {
    let text
    try {
      text = readFileSync(it.file, 'utf8')
    } catch {
      continue
    }
    const next = setMetaFields(text, { status: 'superseded', superseded_by: base })
    if (next !== null) plans.push({ file: it.file, text: next, order: 0 })
  }
  const selfNext = setMetaFields(checked.text, { status: 'active', superseded_by: null })
  if (selfNext === null) return { ok: false, error: 'frontmatter 不可写', superseded: [] }
  plans.push({ file: abs, text: selfNext, order: 1 })
  const written = []
  try {
    for (const p of plans) {
      p.tmp = `${p.file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
      writeFileSync(p.tmp, p.text)
      written.push(p)
    }
    for (const p of plans.sort((a, b) => a.order - b.order)) {
      renameSync(p.tmp, p.file)
      p.done = true
    }
  } catch (err) {
    for (const p of written) {
      if (p.done) continue
      try {
        unlinkSync(p.tmp)
      } catch {
        /* tmp 可能已改名 */
      }
    }
    return { ok: false, error: `写入失败：${err.message}`, superseded: [] }
  }
  return { ok: true, superseded: others.map((o) => o.name) }
}

function auditDir(root, delivery) {
  const raw = String(delivery || '').trim()
  const safe = raw && raw !== 'none' && DELIVERY_RE.test(raw) ? raw : 'adhoc'
  return join(root, '.claude', 'logs', 'handoff', safe)
}

function audit(root, delivery, entry) {
  try {
    const dir = auditDir(root, delivery)
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'events.jsonl'),
      `${JSON.stringify({ timestamp: new Date().toISOString(), ...entry })}\n`,
      { flag: 'a' },
    )
  } catch {
    /* 审计失败不影响交接（工具脚本仍从 stdout/stderr 报结论） */
  }
}

function printErrors(errors) {
  for (const e of errors) process.stderr.write(`handoff: ${e}\n`)
}

/** 文件名 slug：小写、非字母数字折叠为连字符，空则 task。 */
function slugify(input) {
  const slug = String(input || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '')
  return slug || 'task'
}

/** 文件名时间戳前缀 yyyyMMddHHmmss（本地时间；各字段补零，字典序即时间序）。 */
function stamp(date) {
  const p = (n, width = 2) => String(n).padStart(width, '0')
  return (
    p(date.getFullYear(), 4) +
    p(date.getMonth() + 1) +
    p(date.getDate()) +
    p(date.getHours()) +
    p(date.getMinutes()) +
    p(date.getSeconds())
  )
}

/** 新会话续做提示词：spawn 与 prompt 共用，保证两条入口说法一致。 */
function handoffPrompt(abs) {
  return (
    `读取交接文件 ${abs}：先通读 User ask 的原始约束、What is true 的已确认结论与决定、What is ruled out 的排除项与 Do not，继承会话上下文后再按「Next move」接着做。` +
    `不重复已排除方向。` +
    `动手前先判断原方向是否还成立：证据不足、需要用户拍板或原假设不成立时，把交接标 status: blocked 并写明卡点后停下，不猜着继续。` +
    `任务真完成标 status: done；需要再交接就跑 handoff.sh new 写新一代，新交接 validate 通过时脚本会把本代自动置 superseded。`
  )
}

/** 解析 new 的参数：第一个非 flag 作 slug，--delivery 取值。 */
function parseNewArgs(args) {
  let slug = ''
  let delivery = 'none'
  for (let i = 0; i < args.length; i += 1) {
    const a = args[i]
    if (a === '--delivery') delivery = String(args[i + 1] || '').trim() || 'none'
    else if (a.startsWith('--delivery=')) delivery = a.slice('--delivery='.length).trim() || 'none'
    else if (!a.startsWith('--') && !slug) slug = a
  }
  return { slug, delivery }
}

/** 生成 draft 骨架：frontmatter 只写 status/from/delivery，正文留给会话补全。 */
function cmdNew(args) {
  const { slug: rawSlug, delivery } = parseNewArgs(args)
  if (delivery !== 'none' && !DELIVERY_RE.test(delivery)) {
    printErrors([`delivery 须为安全路径段或 none（现 ${delivery}）`])
    return 2
  }
  const root = projectRoot()
  const dir = handoffDir(root)
  const slug = slugify(rawSlug)
  const now = new Date()
  const ts = stamp(now)
  mkdirSync(dir, { recursive: true })
  let name = `handoff-${ts}-${slug}.md`
  for (let n = 2; existsSync(join(dir, name)); n += 1) name = `handoff-${ts}-${slug}-${n}.md`
  const abs = join(dir, name)
  const sessionId = String(process.env.CLAUDE_CODE_SESSION_ID || '').trim() || 'unknown'
  const meta = [`status: draft`, `from: ${sessionId}`, `delivery: ${delivery}`].join('\n')
  const body = [
    '',
    `# HANDOFF — ${slug}`,
    '',
    'User ask (verbatim): 待填：用户原话或关键约束原句（不改写）',
    '',
    'Stopped by : manual',
    'Budget used: 待填',
    '',
    '## What is true',
    '- 待填：本次讨论已确认的结论、决定与事实（含依据；代码事实附命令 + 输出要点）',
    '',
    '## What is done',
    '- 待填：已完成的改动（path:line + 验证方式），已提交的给 commit',
    '',
    '## What is ruled out',
    '- 待填：已排除的方向与证据；本轮没有排除动作就写 none 并说明',
    '',
    '## Where it broke',
    '- 待填：错误签名与出现次数；没有就写 none',
    '',
    '## Next move',
    '- 待填：接手第一步的具体动作（文件/命令/参数）',
    '',
    '## Do not',
    '- 待填：刚浪费预算、下一个会话禁止重复的动作',
    '',
  ].join('\n')
  writeFileSync(abs, `---\n${meta}\n---\n${body}`)
  process.stdout.write(
    `交接骨架已创建：${abs}\n` +
      `status=draft · from=${sessionId} · delivery=${delivery}\n` +
      '下一步：补全正文 → validate（通过自动置 active）→ prompt\n',
  )
  return 0
}

function cmdValidate(file) {
  const res = withLock(() => {
    const abs = resolve(file)
    const checked = checkStructure(abs)
    if (!checked.ok) return { errors: checked.errors, abs }
    const status = String(checked.meta.status ?? '').trim()
    if (status === 'draft' || status === 'active') {
      const applied = applyActivation(abs, checked)
      if (!applied.ok) return { errors: [applied.error], abs }
      audit(projectRoot(), checked.meta.delivery, {
        event: 'validate',
        handoff_file: basename(abs),
        handoff_status: 'active',
        ...(applied.superseded.length > 0 ? { superseded_files: applied.superseded } : {}),
      })
      return {
        abs,
        activated: status === 'draft',
        superseded: applied.superseded,
        meta: checked.meta,
      }
    }
    return { abs, noteStatus: status, meta: checked.meta }
  })
  if (!res.locked) {
    printErrors(['另一个交接操作正在进行（.lock 超时），请稍后重试'])
    return 2
  }
  const r = res.value
  if (r.errors) {
    printErrors(r.errors)
    return 2
  }
  if (r.noteStatus) {
    process.stdout.write(
      `handoff 校验通过（结构门禁）：${r.abs}（status=${r.noteStatus}，未激活）\n` +
        `note: 恢复为 active 请跑 handoff.sh activate ${file}\n`,
    )
    return 0
  }
  const sup = r.superseded.length > 0 ? `，已收口其它 active：${r.superseded.join(', ')}` : ''
  process.stdout.write(
    `handoff 校验通过（结构门禁）：${r.abs}（status=active${r.activated ? '，由 draft 激活' : ''}）${sup}\n`,
  )
  return 0
}

function cmdActivate(file) {
  const res = withLock(() => {
    const abs = resolve(file)
    const checked = checkStructure(abs)
    if (!checked.ok) return { errors: checked.errors, abs }
    const applied = applyActivation(abs, checked)
    if (!applied.ok) return { errors: [applied.error], abs }
    audit(projectRoot(), checked.meta.delivery, {
      event: 'activate',
      handoff_file: basename(abs),
      handoff_status: 'active',
      ...(applied.superseded.length > 0 ? { superseded_files: applied.superseded } : {}),
    })
    return { abs, superseded: applied.superseded }
  })
  if (!res.locked) {
    printErrors(['另一个交接操作正在进行（.lock 超时），请稍后重试'])
    return 2
  }
  const r = res.value
  if (r.errors) {
    printErrors(r.errors)
    return 2
  }
  const sup = r.superseded.length > 0 ? `，已收口其它 active：${r.superseded.join(', ')}` : ''
  process.stdout.write(`handoff 已激活：${r.abs}（status=active）${sup}\n`)
  return 0
}

function cmdPrompt(file) {
  const res = withLock(() => {
    const abs = resolve(file)
    const checked = checkStructure(abs)
    if (!checked.ok) return { errors: checked.errors, abs }
    const status = String(checked.meta.status ?? '').trim()
    if (status !== 'active') {
      const hint = status === 'draft' ? '先跑 validate' : `恢复请跑 handoff.sh activate ${file}`
      return { errors: [`status=${status}，只有 active 交接可输出续做提示词（${hint}）`], abs }
    }
    return { abs }
  })
  if (!res.locked) {
    printErrors(['另一个交接操作正在进行（.lock 超时），请稍后重试'])
    return 2
  }
  const r = res.value
  if (r.errors) {
    printErrors(r.errors)
    return 2
  }
  process.stdout.write(`${handoffPrompt(r.abs)}\n`)
  return 0
}

function cmdSpawn(file) {
  const res = withLock(() => {
    const abs = resolve(file)
    const checked = checkStructure(abs)
    if (!checked.ok) return { errors: checked.errors, abs }
    const status = String(checked.meta.status ?? '').trim()
    if (status !== 'active') return { errors: [`status=${status}，只有 active 交接可拉起`], abs }
    return { abs, meta: checked.meta }
  })
  if (!res.locked) {
    printErrors(['另一个交接操作正在进行（.lock 超时），请稍后重试'])
    return 2
  }
  const v = res.value
  const meta = v.meta || {}
  if (v.errors) {
    printErrors(v.errors)
    audit(projectRoot(), meta.delivery, {
      event: 'blocked',
      handoff_file: basename(resolve(file)),
      validation_errors: v.errors,
    })
    return 2
  }
  const bin = envStr('HANDOFF_CLAUDE_BIN', 'claude')
  if ((bin.includes('/') || bin.includes('\\')) && !existsSync(bin)) {
    printErrors([`HANDOFF_CLAUDE_BIN 指向的 CLI 不存在：${bin}`])
    return 1
  }
  const root = projectRoot()
  const sessionId = randomUUID()
  const parentSession = String(process.env.CLAUDE_CODE_SESSION_ID || meta.from || '')
  const sessionFile = join(auditDir(root, meta.delivery), 'sessions', `${sessionId}.jsonl`)
  const args = [
    '-p',
    handoffPrompt(v.abs),
    '--session-id',
    sessionId,
    '--permission-mode',
    envStr('HANDOFF_PERMISSION_MODE', 'acceptEdits'),
    '--output-format',
    'stream-json',
    '--verbose',
  ]
  const budgetRaw = envStr('HANDOFF_MAX_BUDGET_USD', 'off')
  // off / none / 不限 / 未设置 → 不传预算上限；其余按美元值传给 CLI
  const budget = /^(off|none|不限)$/i.test(budgetRaw) ? '' : budgetRaw
  if (budget) args.push('--max-budget-usd', budget)
  const childEnv = { ...process.env }
  delete childEnv.CLAUDE_CODE_CHILD_SESSION
  for (const key of Object.keys(childEnv)) {
    if (/^CLAUDE_CODE_MESSAGING/i.test(key)) delete childEnv[key]
  }
  childEnv.CLAUDE_CODE_FORCE_SESSION_PERSISTENCE = '1'
  try {
    mkdirSync(dirname(sessionFile), { recursive: true })
    const fd = openSync(sessionFile, 'a')
    const child = spawn(bin, args, {
      cwd: root,
      env: childEnv,
      detached: true,
      stdio: ['ignore', fd, fd],
    })
    child.unref()
    closeSync(fd)
  } catch (err) {
    printErrors([`拉起会话失败：${err.message}`])
    audit(root, meta.delivery, {
      event: 'blocked',
      handoff_file: basename(v.abs),
      reason: 'spawn-error',
    })
    return 1
  }
  audit(root, meta.delivery, {
    event: 'spawn',
    handoff_file: basename(v.abs),
    parent_session_id: parentSession,
    child_session_id: sessionId,
    working_directory: root,
    permission_mode: envStr('HANDOFF_PERMISSION_MODE', 'acceptEdits'),
    max_budget_usd: budget || null,
  })
  process.stdout.write(
    `handoff 已拉起：父会话 ${parentSession || '?'} → 子会话 ${sessionId}\n` +
      `  交接：${v.abs}\n  输出：${sessionFile}\n`,
  )
  return 0
}

function cmdStatus(workspace) {
  const dir = resolve(workspace || handoffDir())
  const items = scanHandoffs(dir, '')
  if (items.length === 0) {
    process.stdout.write(`无交接文件：${dir}\n`)
    return 0
  }
  for (const it of items.slice().reverse()) {
    const status = String(it.meta.status || '?').trim()
    const from = it.meta.from || '?'
    const delivery = it.meta.delivery || 'none'
    process.stdout.write(`${status}\tfrom=${from}\tdelivery=${delivery}\t${it.name}\n`)
  }
  return 0
}

function usage() {
  process.stderr.write(
    '用法：handoff.sh new <slug> [--delivery <id>] | validate <file> | activate <file> | prompt <file> | spawn <file> | status [dir]\n',
  )
  return 2
}

const [cmd, ...rest] = process.argv.slice(2)
try {
  let code
  if (cmd === 'new') code = rest.length > 0 ? cmdNew(rest) : usage()
  else if (cmd === 'validate') code = rest[0] ? cmdValidate(rest[0]) : usage()
  else if (cmd === 'activate') code = rest[0] ? cmdActivate(rest[0]) : usage()
  else if (cmd === 'prompt') code = rest[0] ? cmdPrompt(rest[0]) : usage()
  else if (cmd === 'spawn') code = rest[0] ? cmdSpawn(rest[0]) : usage()
  else if (cmd === 'status') code = cmdStatus(rest[0])
  else code = usage()
  process.exit(code)
} catch (err) {
  process.stderr.write(`handoff: ${err?.message || err}\n`)
  process.exit(1)
}
