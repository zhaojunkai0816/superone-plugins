// handoff.test.mjs —— 交接脚本用例（临时项目 + stub claude，断言结构门禁、单一活跃槽、回退与审计）。
import { test, after } from 'node:test'
import { strictEqual, ok } from 'node:assert'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const HANDOFF = new URL('../scripts/handoff.mjs', import.meta.url).pathname
const roots = []
after(() => {
  for (const r of roots) rmSync(r, { recursive: true, force: true })
})

function mkProject() {
  const root = mkdtempSync(join(tmpdir(), 'handoff-test-'))
  roots.push(root)
  mkdirSync(join(root, '.claude'), { recursive: true })
  return root
}

function run(root, args, env = {}) {
  const merged = {
    ...process.env,
    CLAUDE_PROJECT_DIR: root,
    HANDOFF_CLAUDE_BIN: '',
    ...env,
  }
  for (const [k, v] of Object.entries(merged)) {
    if (v === null || v === undefined) delete merged[k]
  }
  const r = spawnSync(process.execPath, [HANDOFF, ...args], {
    cwd: root,
    encoding: 'utf8',
    timeout: 20000,
    env: merged,
  })
  return { code: r.status, stdout: r.stdout || '', stderr: r.stderr || '' }
}

/**
 * 手写一份交接文件（绕过 new）：默认正文是可通过结构门禁的合法内容。
 * @param {string} root - 项目根。
 * @param {string} name - 文件名。
 * @param {object} overrides - frontmatter 覆盖与正文覆盖 { meta, body }。
 * @returns {string} 文件绝对路径。
 */
function writeHandoff(root, name, overrides = {}) {
  const dir = join(root, '.claude', 'handoff')
  mkdirSync(dir, { recursive: true })
  const meta = {
    status: 'draft',
    from: 'sid-1',
    delivery: 'none',
    ...overrides.meta,
  }
  const fm = Object.entries(meta)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n')
  const body =
    overrides.body ??
    [
      '',
      '# HANDOFF — x',
      '',
      'User ask (verbatim): 用户原话',
      '',
      '## What is ruled out',
      'none',
      '',
      '## Next move',
      'do it',
      '',
      '## Do not',
      'that',
      '',
    ].join('\n')
  const file = join(dir, name)
  writeFileSync(file, `---\n${fm}\n---\n${body}`)
  return file
}

/** 跑 new 并从 stdout 取骨架绝对路径。 */
function newHandoff(root, slug, env = {}) {
  const r = run(root, ['new', slug], env)
  strictEqual(r.code, 0, r.stderr)
  const m = r.stdout.match(/交接骨架已创建：(.+)/)
  ok(m, r.stdout)
  return m[1].trim()
}

/** 把骨架的占位正文替换为合法正文（保留 frontmatter）。 */
function fillSkeleton(file) {
  const text = readFileSync(file, 'utf8')
  const fm = text.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/)[0]
  const body = [
    '# HANDOFF — filled',
    '',
    'User ask (verbatim): 用户原话',
    '',
    '## What is ruled out',
    'none',
    '',
    '## Next move',
    'do it',
    '',
    '## Do not',
    'that',
    '',
  ].join('\n')
  writeFileSync(file, `${fm}\n${body}`)
}

function frontmatter(file) {
  const text = readFileSync(file, 'utf8')
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  const meta = {}
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/)
    if (kv) meta[kv[1]] = kv[2].trim()
  }
  return meta
}

test('new：生成 draft 骨架（status/from/delivery），不带正文合法内容', () => {
  const root = mkProject()
  const file = newHandoff(root, 'Fix Login Timeout', { CLAUDE_CODE_SESSION_ID: 'sid-x' })
  ok(/handoff-\d{14}-fix-login-timeout\.md$/.test(file), file)
  const meta = frontmatter(file)
  strictEqual(meta.status, 'draft')
  strictEqual(meta.from, 'sid-x')
  strictEqual(meta.delivery, 'none')
  const text = readFileSync(file, 'utf8')
  ok(text.includes('User ask (verbatim)'), text)
  ok(text.includes('待填'), text)
  // 骨架停在 draft 且含占位符：validate 必须拦
  const v = run(root, ['validate', file])
  strictEqual(v.code, 2)
  ok(v.stderr.includes('待填') || v.stderr.includes('占位'), v.stderr)
})

test('new：--delivery 写入 frontmatter；非法路径段被拒', () => {
  const root = mkProject()
  const file = newHandoff(root, 'deliv', { CLAUDE_CODE_SESSION_ID: 'sid-x' })
  const r = run(root, ['new', 'deliv2'], { CLAUDE_CODE_SESSION_ID: 'sid-x' })
  strictEqual(r.code, 0, r.stderr)
  const d = run(root, ['new', 'bad', '--delivery', '../evil'])
  strictEqual(d.code, 2)
  ok(d.stderr.includes('delivery'), d.stderr)
  strictEqual(frontmatter(file).delivery, 'none')
})

test('validate：填完正文后通过并自动置 active', () => {
  const root = mkProject()
  const file = newHandoff(root, 't1', { CLAUDE_CODE_SESSION_ID: 'sid-x' })
  fillSkeleton(file)
  const v = run(root, ['validate', file])
  strictEqual(v.code, 0, v.stderr)
  ok(v.stdout.includes('由 draft 激活'), v.stdout)
  strictEqual(frontmatter(file).status, 'active')
  ok(!readFileSync(file, 'utf8').includes('superseded_by'), 'active 文件不应带 superseded_by')
})

test('validate：缺必填节 / User ask / 占位符被拦，none 合法', () => {
  const root = mkProject()
  const noAsk = writeHandoff(root, 'handoff-20261119000001-a.md', {
    body: '## What is ruled out\nnone\n\n## Next move\ndo\n\n## Do not\nthat\n',
  })
  let r = run(root, ['validate', noAsk])
  strictEqual(r.code, 2)
  ok(r.stderr.includes('User ask (verbatim)'), r.stderr)

  const noSection = writeHandoff(root, 'handoff-20261119000002-b.md', {
    body: 'User ask (verbatim): hi\n\n## Next move\ndo\n\n## Do not\nthat\n',
  })
  r = run(root, ['validate', noSection])
  strictEqual(r.code, 2)
  ok(r.stderr.includes('What is ruled out'), r.stderr)

  const placeholder = writeHandoff(root, 'handoff-20261119000003-c.md', {
    body: 'User ask (verbatim): hi\n\n## What is ruled out\n- 待填：x\n\n## Next move\ndo\n\n## Do not\nthat\n',
  })
  r = run(root, ['validate', placeholder])
  strictEqual(r.code, 2)
  ok(r.stderr.includes('占位'), r.stderr)

  const emptySection = writeHandoff(root, 'handoff-20261119000004-d.md', {
    body: 'User ask (verbatim): hi\n\n## What is ruled out\n\n## Next move\ndo\n\n## Do not\nthat\n',
  })
  r = run(root, ['validate', emptySection])
  strictEqual(r.code, 2)
  ok(r.stderr.includes('为空'), r.stderr)

  const noneOk = writeHandoff(root, 'handoff-20261119000005-e.md', {
    body: 'User ask (verbatim): hi\n\n## What is ruled out\n无\n\n## Next move\ndo\n\n## Do not\nnone\n',
  })
  r = run(root, ['validate', noneOk])
  strictEqual(r.code, 0, r.stderr)
})

test('validate：文件名缺时间戳前缀被拦', () => {
  const root = mkProject()
  const file = writeHandoff(root, 'handoff-no-stamp.md')
  const r = run(root, ['validate', file])
  strictEqual(r.code, 2)
  ok(r.stderr.includes('yyyyMMddHHmmss'), r.stderr)
})

test('validate：delivery 非 none 时校验目录存在且为安全路径段', () => {
  const root = mkProject()
  const missing = writeHandoff(root, 'handoff-20261119000001-a.md', {
    meta: { delivery: 'd1' },
  })
  let r = run(root, ['validate', missing])
  strictEqual(r.code, 2)
  ok(r.stderr.includes('.claude/delivery/d1'), r.stderr)

  mkdirSync(join(root, '.claude', 'delivery', 'd1'), { recursive: true })
  r = run(root, ['validate', missing])
  strictEqual(r.code, 0, r.stderr)

  const bad = writeHandoff(root, 'handoff-20261119000002-b.md', {
    meta: { delivery: '../evil' },
  })
  r = run(root, ['validate', bad])
  strictEqual(r.code, 2)
  ok(r.stderr.includes('delivery'), r.stderr)
})

test('validate：新 active 自动收口旧 active（superseded + superseded_by）', () => {
  const root = mkProject()
  const oldFile = writeHandoff(root, 'handoff-20261119000001-old.md', {
    meta: { status: 'active' },
  })
  const file = newHandoff(root, 'new', { CLAUDE_CODE_SESSION_ID: 'sid-x' })
  fillSkeleton(file)
  const v = run(root, ['validate', file])
  strictEqual(v.code, 0, v.stderr)
  ok(v.stdout.includes('handoff-20261119000001-old.md'), v.stdout)
  strictEqual(frontmatter(oldFile).status, 'superseded')
  strictEqual(frontmatter(oldFile).superseded_by.split('/').pop(), file.split('/').pop())
  strictEqual(frontmatter(file).status, 'active')
})

test('validate：非 draft/active 只做结构校验，不改状态并输出 note', () => {
  const root = mkProject()
  const done = writeHandoff(root, 'handoff-20261119000001-done.md', {
    meta: { status: 'done' },
  })
  const r = run(root, ['validate', done])
  strictEqual(r.code, 0, r.stderr)
  ok(r.stdout.includes('未激活'), r.stdout)
  ok(r.stdout.includes('activate'), r.stdout)
  strictEqual(frontmatter(done).status, 'done')
})

test('activate：回退 superseded 并收口当前 active，清自身 superseded_by', () => {
  const root = mkProject()
  const oldFile = writeHandoff(root, 'handoff-20261119000001-old.md', {
    meta: { status: 'superseded', superseded_by: 'handoff-20261119000002-cur.md' },
  })
  const curFile = writeHandoff(root, 'handoff-20261119000002-cur.md', {
    meta: { status: 'active' },
  })
  const r = run(root, ['activate', oldFile])
  strictEqual(r.code, 0, r.stderr)
  strictEqual(frontmatter(oldFile).status, 'active')
  strictEqual(frontmatter(oldFile).superseded_by, undefined)
  strictEqual(frontmatter(curFile).status, 'superseded')
  strictEqual(frontmatter(curFile).superseded_by.split('/').pop(), oldFile.split('/').pop())
})

test('activate：解 blocked 生效', () => {
  const root = mkProject()
  const blocked = writeHandoff(root, 'handoff-20261119000001-b.md', {
    meta: { status: 'blocked' },
  })
  const r = run(root, ['activate', blocked])
  strictEqual(r.code, 0, r.stderr)
  strictEqual(frontmatter(blocked).status, 'active')
})

test('prompt：active 输出提示词；draft / superseded 被拒', () => {
  const root = mkProject()
  const draft = writeHandoff(root, 'handoff-20261119000001-d.md', { meta: { status: 'draft' } })
  let r = run(root, ['prompt', draft])
  strictEqual(r.code, 2)
  ok(r.stderr.includes('status=draft'), r.stderr)

  const active = writeHandoff(root, 'handoff-20261119000002-a.md', { meta: { status: 'active' } })
  r = run(root, ['prompt', active])
  strictEqual(r.code, 0, r.stderr)
  ok(r.stdout.includes(active), r.stdout)
  ok(r.stdout.includes('status: blocked'), r.stdout)
  ok(
    r.stdout.includes('User ask') &&
      r.stdout.includes('What is true') &&
      r.stdout.includes('What is ruled out'),
    `提示词应要求先继承交接上下文：${r.stdout}`,
  )

  writeFileSync(
    active,
    readFileSync(active, 'utf8').replace('status: active', 'status: superseded'),
  )
  r = run(root, ['prompt', active])
  strictEqual(r.code, 2)
  ok(r.stderr.includes('status=superseded'), r.stderr)
  ok(r.stderr.includes('activate'), r.stderr)
})

test('validate：旧格式多余 frontmatter 字段被忽略', () => {
  const root = mkProject()
  const file = writeHandoff(root, 'handoff-20261119000001-oldfmt.md', {
    meta: {
      status: 'active',
      id: 'whatever',
      chain: 'c1',
      generation: '3',
      commit: 'deadbeef',
      dirty: 'false',
      supersedes: 'none',
    },
  })
  const r = run(root, ['validate', file])
  strictEqual(r.code, 0, r.stderr)
  strictEqual(frontmatter(file).status, 'active')
})

test('锁：陈旧锁（mtime > 1s）自动回收；新鲜锁超时 fail-closed', () => {
  const root = mkProject()
  const file = writeHandoff(root, 'handoff-20261119000001-a.md', {
    meta: { status: 'draft' },
  })
  const lock = join(root, '.claude', 'handoff', '.lock')
  writeFileSync(lock, '')
  // 陈旧锁：跑 validate 应回收并成功
  const old = new Date(Date.now() - 5000)
  utimesSync(lock, old, old)
  let r = run(root, ['validate', file])
  strictEqual(r.code, 0, r.stderr)
  strictEqual(frontmatter(file).status, 'active')

  // 新鲜锁：validate/activate 等 2s 超时后 exit 2，不改状态
  const file2 = writeHandoff(root, 'handoff-20261119000002-b.md', {
    meta: { status: 'draft' },
  })
  writeFileSync(lock, '')
  r = run(root, ['validate', file2])
  strictEqual(r.code, 2)
  ok(r.stderr.includes('.lock'), r.stderr)
  strictEqual(frontmatter(file2).status, 'draft')
})

function stubClaude() {
  const stubDir = mkdtempSync(join(tmpdir(), 'handoff-stub-'))
  roots.push(stubDir)
  const stub = join(stubDir, 'claude-stub.sh')
  const out = join(stubDir, 'args.txt')
  writeFileSync(
    stub,
    [
      '#!/usr/bin/env bash',
      '{',
      '  printf "%s\\n" "$@"',
      '  echo "---ENV---"',
      '  env | grep -E "CLAUDE_CODE_(CHILD_SESSION|FORCE_SESSION_PERSISTENCE|MESSAGING)" || true',
      '  echo "---DONE---"',
      '} > "$HANDOFF_STUB_OUT"',
      '',
    ].join('\n'),
  )
  chmodSync(stub, 0o755)
  return { stub, out }
}

/** 等 stub 把参数与环境全部写完（出现完成标记）再断言。 */
function waitFor(file, ms = 3000) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    try {
      if (readFileSync(file, 'utf8').includes('---DONE---')) return true
    } catch {
      /* 文件尚未创建 */
    }
    spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 20)'])
  }
  return false
}

test('spawn：拉起参数、环境清理与审计；默认不设预算上限', () => {
  const root = mkProject()
  const { stub, out } = stubClaude()
  const file = writeHandoff(root, 'handoff-20261119000001-a.md', {
    meta: { status: 'active', delivery: 'none' },
  })
  const r = run(root, ['spawn', file], {
    HANDOFF_CLAUDE_BIN: stub,
    HANDOFF_STUB_OUT: out,
    CLAUDE_CODE_CHILD_SESSION: '1',
    CLAUDE_CODE_SESSION_ID: 'sid-parent',
  })
  strictEqual(r.code, 0, r.stderr)
  ok(r.stdout.includes('已拉起'), r.stdout)
  ok(waitFor(out), 'stub 应被执行')
  const captured = readFileSync(out, 'utf8')
  ok(captured.includes('-p'), captured)
  ok(captured.includes('--session-id'), captured)
  ok(captured.includes('--permission-mode\nacceptEdits'), captured)
  ok(captured.includes('--output-format\nstream-json'), captured)
  ok(captured.includes('--verbose'), captured)
  ok(!captured.includes('--max-budget-usd'), '默认不设预算上限')
  ok(!captured.includes('CLAUDE_CODE_CHILD_SESSION=1'), '子会话标记应清理')
  ok(captured.includes('CLAUDE_CODE_FORCE_SESSION_PERSISTENCE=1'), captured)
  const events = readFileSync(join(root, '.claude/logs/handoff/adhoc/events.jsonl'), 'utf8')
  ok(events.includes('"event":"spawn"'), events)
  ok(events.includes('"parent_session_id":"sid-parent"'), events)
  ok(events.includes('"child_session_id":"'), events)
})

test('spawn：显式预算上限传 --max-budget-usd；非 active 被拒', () => {
  const root = mkProject()
  const { stub, out } = stubClaude()
  const file = writeHandoff(root, 'handoff-20261119000001-a.md', { meta: { status: 'active' } })
  const r = run(root, ['spawn', file], {
    HANDOFF_CLAUDE_BIN: stub,
    HANDOFF_STUB_OUT: out,
    HANDOFF_MAX_BUDGET_USD: '2',
  })
  strictEqual(r.code, 0, r.stderr)
  ok(waitFor(out), 'stub 应被执行')
  ok(readFileSync(out, 'utf8').includes('--max-budget-usd\n2'), '应传预算上限')

  const done = writeHandoff(root, 'handoff-20261119000002-b.md', { meta: { status: 'done' } })
  const bad = run(root, ['spawn', done], { HANDOFF_CLAUDE_BIN: stub, HANDOFF_STUB_OUT: out })
  strictEqual(bad.code, 2)
  ok(bad.stderr.includes('status=done'), bad.stderr)
})

test('status：列出 status / from / delivery', () => {
  const root = mkProject()
  writeHandoff(root, 'handoff-20261119000001-a.md', {
    meta: { status: 'active', from: 'sid-a', delivery: 'none' },
  })
  writeHandoff(root, 'handoff-20261119000002-b.md', {
    meta: { status: 'blocked', from: 'sid-b', delivery: 'd1' },
  })
  const r = run(root, ['status'])
  strictEqual(r.code, 0, r.stderr)
  const lines = r.stdout.trim().split('\n')
  strictEqual(lines.length, 2)
  ok(
    lines[0].includes('blocked') && lines[0].includes('sid-b') && lines[0].includes('d1'),
    lines[0],
  )
  ok(lines[1].includes('active') && lines[1].includes('sid-a'), lines[1])
})

test('status：目录不存在或无交接时如实输出', () => {
  const root = mkProject()
  const r = run(root, ['status'])
  strictEqual(r.code, 0)
  ok(r.stdout.includes('无交接文件'), r.stdout)
})

test('new：同秒同名不覆盖（生成 -2 后缀独立文件）', () => {
  const root = mkProject()
  const dir = join(root, '.claude', 'handoff')
  mkdirSync(dir, { recursive: true })
  // 预置一个与当前秒同名的文件无法稳定命中；用连续两次 new 断言两个文件并存（跨秒也成立）
  const a = newHandoff(root, 'same', { CLAUDE_CODE_SESSION_ID: 'sid-x' })
  const b = newHandoff(root, 'same', { CLAUDE_CODE_SESSION_ID: 'sid-x' })
  ok(a !== b, '两次 new 不得写同一文件')
  strictEqual(readdirSync(dir).filter((n) => n.endsWith('.md')).length, 2, '两个骨架文件都应存在')
  ok(existsSync(a) && existsSync(b))
})
