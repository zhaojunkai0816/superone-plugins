// worktree.test.mjs —— guardian 哨兵引擎测试（stdin 模拟 + 协议断言 + 异常留痕元检查）。
import { test, after } from 'node:test'
import { strictEqual, ok, doesNotThrow } from 'node:assert'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { mkdtempSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { freshLogDir, runHook, watch, assertNoEngineErrors } from './harness.mjs'
import { acquireLock, normalizeFailureSignature, releaseLock, withLock } from '../lib/hook-log.mjs'

const GUARD = new URL('../scripts/worktree.mjs', import.meta.url).pathname
const dirs = []
function setup() {
  const dir = watch(freshLogDir())
  dirs.push(dir)
  return dir
}
/** 在隔离项目根写一份 active 交接文件（activeHandoff 的扫描目标）。 */
function writeActiveHandoff(proj, name = 'handoff-20261123000001-t1.md', status = 'active') {
  const d = join(proj, '.claude', 'handoff')
  mkdirSync(d, { recursive: true })
  writeFileSync(
    join(d, name),
    `---\nstatus: ${status}\nfrom: s1\ndelivery: none\n---\n\n` +
      `# HANDOFF — t\n\n## What is ruled out\nnone\n\n## Agents\nnone\n\n## Next move\ndo\n\n## Do not\nthat\n`,
  )
  return join(d, name)
}
after(() => {
  for (const p of homeProjects) rmSync(p, { recursive: true, force: true })
  assertNoEngineErrors()
})
// 租约测试的项目根不能落在 $TMPDIR（classifyPath 把 /tmp 与 /var/folders 当 scratch 豁免）
const homeProjects = []
function mkHomeProject(prefix) {
  const p = mkdtempSync(join(homedir(), prefix))
  homeProjects.push(p)
  return p
}

/** 独立 git 仓库（home 下，避开 scratch 豁免）：主工作区写门靠 --git-dir / --git-common-dir 判定检出。 */
function mkGitRepo() {
  const root = mkHomeProject('guardian-git-')
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { stdio: 'ignore' })
  git('init', '-q')
  git('config', 'user.email', 'test@example.com')
  git('config', 'user.name', 'test')
  writeFileSync(join(root, '.gitignore'), '.claude/todo/\n')
  mkdirSync(join(root, 'src'), { recursive: true })
  writeFileSync(join(root, 'src', 'seed.ts'), 'export {}\n')
  git('add', '.')
  git('commit', '-q', '-m', 'seed')
  return root
}

const sid = (n) => `sid-${n}`

/** 新布局会话目录：sessions/<时间戳>，按目录内容（状态/流水的 session_id）认领；无命中返回 null。 */
function sessDir(root, sidValue) {
  let names
  try {
    names = readdirSync(join(root, 'sessions')).sort().reverse()
  } catch {
    return null
  }
  const needle = `"session_id":"${sidValue}"`
  for (const name of names) {
    const d = join(root, 'sessions', name)
    try {
      const st = JSON.parse(readFileSync(join(d, 'worktree-state.json'), 'utf8'))
      if ((st.session_id || '') === sidValue) return d
    } catch {
      /* 无状态文件：看流水 */
    }
    try {
      if (readFileSync(join(d, 'worktree.jsonl'), 'utf8').includes(needle)) return d
    } catch {
      /* 无流水：下一目录 */
    }
  }
  return null
}

/** 会话状态文件路径（sessions/<...>/worktree-state.json）；文件不存在返回 null。 */
function statePath(dir, sidValue) {
  const d = sessDir(dir, sidValue)
  const p = d ? join(d, 'worktree-state.json') : null
  return p && existsSync(p) ? p : null
}

/** 会话聚合流水路径（sessions/<...>/worktree.jsonl）；文件不存在返回 null。 */
function streamPath(dir, sidValue) {
  const d = sessDir(dir, sidValue)
  const p = d ? join(d, 'worktree.jsonl') : null
  return p && existsSync(p) ? p : null
}

const pcEnv = (dir) => ({ WORKTREE_LOG_DIR: dir })
function freshRoot() {
  return mkHomeProject('worktree-root-')
}
function cleanupRoot(root) {
  rmSync(root, { recursive: true, force: true })
}
const failPayload = (command, error, extra = {}) => ({
  hook_event_name: 'PostToolUseFailure',
  session_id: sid('x'),
  cwd: process.cwd(),
  tool_name: 'Bash',
  tool_input: { command },
  error,
  ...extra,
})
const writePayload = (root, file, extra = {}) => ({
  hook_event_name: 'PreToolUse',
  session_id: sid('x'),
  cwd: root,
  tool_name: 'Edit',
  tool_input: { file_path: file },
  ...extra,
})

// ── 失败签名归一化：顺序敏感（stop-line 踩坑收编：先剥引号串再匹配路径）─────────────────────────
test('会话目录名 = 时间戳-完整 session_id', () => {
  const dir = setup()
  const root = freshRoot()
  const r = runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), {
    WORKTREE_LOG_DIR: dir,
  })
  strictEqual(r.code, 0)
  const names = readdirSync(join(dir, 'sessions'))
  ok(
    names.some((n) => /^\d{14}-sid-x$/.test(n)),
    `会话目录应为 <时间戳>-<session_id>：${names.join(', ')}`,
  )
  cleanupRoot(root)
})

// ── 失败循环哨兵 ─────────────────────────────────────────────────────────────
test('scratch 与交接文件不进改动记录', () => {
  const dir = setup()
  const root = freshRoot()
  const env = { WORKTREE_LOG_DIR: dir }
  for (const f of [
    '/tmp/scratch/x.js',
    join(root, 'HANDOFF-loop.md'),
    join(root, 'handoff-loop.md'),
    join(root, '.claude/logs/hook/hooks.jsonl'),
  ]) {
    const r = runHook(GUARD, ['prewrite'], writePayload(root, f), env)
    strictEqual(r.code, 0)
    strictEqual(r.stdout, '', `scratch/交接文件应豁免：${f}`)
  }
  ok(statePath(dir, sid('x')) === null, 'scratch 写入不应建状态')
  cleanupRoot(root)
})
test('项目根外文件不进改动记录', () => {
  const dir = setup()
  const root = freshRoot()
  const env = { WORKTREE_LOG_DIR: dir }
  for (const f of ['/elsewhere/repo/a.js', '/elsewhere/repo/b.js']) {
    const r = runHook(GUARD, ['prewrite'], writePayload(root, f), env)
    strictEqual(r.stdout, '', '根外文件不应建状态')
  }
  ok(statePath(dir, sid('x')) === null, '根外文件不应建状态')
  cleanupRoot(root)
})
test('重编辑同一文件在改动记录中只记一次', () => {
  const dir = setup()
  const root = freshRoot()
  const env = { WORKTREE_LOG_DIR: dir }
  const f = join(root, 'only.ts')
  strictEqual(runHook(GUARD, ['prewrite'], writePayload(root, f), env).stdout, '')
  strictEqual(
    runHook(GUARD, ['prewrite'], writePayload(root, f), env).stdout,
    '',
    '同文件重编辑应放行',
  )
  const st = JSON.parse(readFileSync(statePath(dir, sid('x')), 'utf8'))
  strictEqual(st.changed_files.length, 1, JSON.stringify(st.changed_files))
  cleanupRoot(root)
})

// ── 会话文件改动记录 ─────────────────────────────────────────────────────────────
test('prewrite 记录的编辑文件进入会话文件改动记录', () => {
  const dir = setup()
  const root = freshRoot()
  runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), {
    WORKTREE_LOG_DIR: dir,
  })
  const st = JSON.parse(readFileSync(statePath(dir, sid('x')), 'utf8'))
  ok(st.changed_files.includes('src/a.ts'), JSON.stringify(st.changed_files))
  cleanupRoot(root)
})
test('NotebookEdit 的 notebook_path 进入会话文件改动记录', () => {
  const dir = setup()
  const root = freshRoot()
  runHook(
    GUARD,
    ['prewrite'],
    {
      hook_event_name: 'PreToolUse',
      session_id: sid('x'),
      cwd: root,
      tool_name: 'NotebookEdit',
      tool_input: { notebook_path: join(root, 'nb.ipynb') },
    },
    { WORKTREE_LOG_DIR: dir },
  )
  const st = JSON.parse(readFileSync(statePath(dir, sid('x')), 'utf8'))
  ok(st.changed_files.includes('nb.ipynb'), JSON.stringify(st.changed_files))
  cleanupRoot(root)
})
test('postok 把 Bash 改动并入会话文件改动记录（去重、跳过 scratch）', () => {
  const dir = setup()
  const root = freshRoot()
  runHook(
    GUARD,
    ['postok'],
    {
      hook_event_name: 'PostToolUse',
      session_id: sid('x'),
      cwd: root,
      tool_name: 'Bash',
      tool_input: { command: 'npm run build' },
      tool_response: {
        bashEditDiff: {
          changedFiles: [join(root, 'src/a.ts'), join(root, 'src/a.ts'), '/tmp/scratch.ts'],
        },
      },
    },
    { WORKTREE_LOG_DIR: dir },
  )
  const st = JSON.parse(readFileSync(statePath(dir, sid('x')), 'utf8'))
  strictEqual(
    st.changed_files.filter((f) => f === 'src/a.ts').length,
    1,
    JSON.stringify(st.changed_files),
  )
  ok(!st.changed_files.some((f) => f.includes('/tmp/')), 'scratch 不应进改动记录')
  cleanupRoot(root)
})
test('UserPromptSubmit 不清会话文件改动记录', () => {
  const dir = setup()
  const root = freshRoot()
  const env = { WORKTREE_LOG_DIR: dir }
  runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'keep.ts')), env)
  runHook(
    GUARD,
    ['prompt'],
    { hook_event_name: 'UserPromptSubmit', session_id: sid('x'), cwd: root, prompt: '继续' },
    env,
  )
  const st = JSON.parse(readFileSync(statePath(dir, sid('x')), 'utf8'))
  ok(st.changed_files.includes('keep.ts'), '文件改动记录应保留')
  cleanupRoot(root)
})

test('prewrite 追加跨会话文件改动流', () => {
  const dir = setup()
  const root = freshRoot()
  runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), {
    WORKTREE_LOG_DIR: dir,
  })
  const lines = readFileSync(join(dir, 'worktree-file-changes.jsonl'), 'utf8').trim().split('\n')
  const entry = JSON.parse(lines.at(-1))
  strictEqual(entry.session_id, sid('x'))
  strictEqual(entry.file_path, 'src/a.ts')
  ok(entry.timestamp)
  cleanupRoot(root)
})
test('并发改动硬门：其他会话窗口内改过文件时 deny 并指路 worktree', () => {
  const dir = setup()
  const root = freshRoot()
  writeFileSync(
    join(dir, 'worktree-file-changes.jsonl'),
    `${JSON.stringify({ timestamp: new Date().toISOString(), session_id: 'other-session', file_path: 'src/other.ts', tool: 'Edit' })}\n`,
  )
  const r = runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), {
    WORKTREE_LOG_DIR: dir,
  })
  strictEqual(r.code, 0)
  const out = JSON.parse(r.stdout).hookSpecificOutput
  strictEqual(out.permissionDecision, 'deny')
  ok(out.permissionDecisionReason.includes('正在本仓写文件'), out.permissionDecisionReason)
  ok(out.permissionDecisionReason.includes('EnterWorktree'), out.permissionDecisionReason)
  cleanupRoot(root)
})
test('并发改动硬门：deny reason 点名同文件冲突', () => {
  const dir = setup()
  const root = freshRoot()
  writeFileSync(
    join(dir, 'worktree-file-changes.jsonl'),
    `${JSON.stringify({ timestamp: new Date().toISOString(), session_id: 'other-session', file_path: 'src/a.ts', tool: 'Edit' })}\n`,
  )
  const r = runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), {
    WORKTREE_LOG_DIR: dir,
  })
  const reason = JSON.parse(r.stdout).hookSpecificOutput.permissionDecisionReason
  ok(reason.includes('分钟前刚被它改过'), reason)
  cleanupRoot(root)
})
test('写冲突：同会话或超过 10 分钟不提示', () => {
  const dir = setup()
  const root = freshRoot()
  const old = new Date(Date.now() - 20 * 60 * 1000).toISOString()
  writeFileSync(
    join(dir, 'worktree-file-changes.jsonl'),
    `${JSON.stringify({ timestamp: new Date().toISOString(), session_id: sid('x'), file_path: 'src/a.ts', tool: 'Edit' })}\n` +
      `${JSON.stringify({ timestamp: old, session_id: 'other-session', file_path: 'src/a.ts', tool: 'Edit' })}\n`,
  )
  const r = runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), {
    WORKTREE_LOG_DIR: dir,
  })
  strictEqual(r.stdout, '')
  cleanupRoot(root)
})
// ── 主工作区写门 ───────────────────────────────────────────────────────────────
test('主工作区写门：显式 deny 时拦项目内文件并指路 worktree', () => {
  const dir = setup()
  const repo = mkGitRepo()
  const r = runHook(GUARD, ['prewrite'], writePayload(repo, join(repo, 'src/a.ts')), {
    WORKTREE_LOG_DIR: dir,
    WORKTREE_MAIN_CHECKOUT_MODE: 'deny',
  })
  strictEqual(r.code, 0)
  const out = JSON.parse(r.stdout).hookSpecificOutput
  strictEqual(out.permissionDecision, 'deny')
  ok(out.permissionDecisionReason.includes('主工作区是集成检出'), out.permissionDecisionReason)
  ok(out.permissionDecisionReason.includes('EnterWorktree'), out.permissionDecisionReason)
})
test('主工作区写门：默认 off，主检出写项目内文件放行', () => {
  const dir = setup()
  const repo = mkGitRepo()
  const r = runHook(GUARD, ['prewrite'], writePayload(repo, join(repo, 'src/a.ts')), {
    WORKTREE_LOG_DIR: dir,
    WORKTREE_MAIN_CHECKOUT_MODE: 'off',
  })
  strictEqual(r.code, 0)
  strictEqual(r.stdout, '')
})
test('主工作区写门：gitignore 覆盖的协作产物放行', () => {
  const dir = setup()
  const repo = mkGitRepo()
  const r = runHook(GUARD, ['prewrite'], writePayload(repo, join(repo, '.claude/todo/note.md')), {
    WORKTREE_LOG_DIR: dir,
    WORKTREE_MAIN_CHECKOUT_MODE: 'deny',
  })
  strictEqual(r.stdout, '')
})
test('主工作区写门：linked worktree 内放行', () => {
  const dir = setup()
  const repo = mkGitRepo()
  const wt = join(repo, '.claude', 'worktrees', 'task-a')
  execFileSync('git', ['-C', repo, 'worktree', 'add', '-q', '-b', 'session-test-task-a', wt], {
    stdio: 'ignore',
  })
  const r = runHook(GUARD, ['prewrite'], writePayload(wt, join(wt, 'src/a.ts')), {
    WORKTREE_LOG_DIR: dir,
    WORKTREE_MAIN_CHECKOUT_MODE: 'deny',
  })
  strictEqual(r.stdout, '')
})
test('并发改动硬门：纯活动零写入只提醒不拦，超窗不提', () => {
  const dir = setup()
  const root = freshRoot()
  const env = { WORKTREE_LOG_DIR: dir }
  const now = Date.now()
  const mkState = (name, session, ageMin) => {
    const d = join(dir, 'sessions', name)
    mkdirSync(d, { recursive: true })
    writeFileSync(
      join(d, 'worktree-state.json'),
      JSON.stringify({
        updated_at: new Date(now - ageMin * 60000).toISOString(),
        session_id: session,
        failure_signatures: {},
        changed_files: [],
        last_prompt: '',
        context: null,
      }),
    )
  }
  mkState('20261206000001', 'aaaa-planning', 2) // 接了任务还在读代码：接住规划期可见性，但只提醒
  mkState('20261206000002', 'cccc-stale', 40) // 超窗口：不算并发
  const r = runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), env)
  const out = JSON.parse(r.stdout).hookSpecificOutput
  ok(out.additionalContext.includes('近期在本仓活动'), out.additionalContext)
  ok(out.additionalContext.includes('aaaa-pla'), out.additionalContext)
  ok(!out.additionalContext.includes('cccc-sta'), out.additionalContext)
  ok(out.permissionDecision !== 'deny')
  // 同源窗口内第二次写不再重复提醒
  const r2 = runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/b.ts')), env)
  strictEqual(r2.stdout, '')
  cleanupRoot(root)
})
test('并发改动硬门：只有自身会话活动时不拦', () => {
  const dir = setup()
  const root = freshRoot()
  const env = { WORKTREE_LOG_DIR: dir }
  const d = join(dir, 'sessions', '20261206000003')
  mkdirSync(d, { recursive: true })
  writeFileSync(
    join(d, 'worktree-state.json'),
    JSON.stringify({
      updated_at: new Date().toISOString(),
      session_id: sid('x'),
      failure_signatures: {},
      changed_files: [],
      last_prompt: '',
      context: null,
    }),
  )
  const r = runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), env)
  strictEqual(r.stdout, '')
  cleanupRoot(root)
})
test('并发改动硬门：worktree 内路径豁免', () => {
  const dir = setup()
  const root = freshRoot()
  writeFileSync(
    join(dir, 'worktree-file-changes.jsonl'),
    `${JSON.stringify({ timestamp: new Date().toISOString(), session_id: 'other-session', file_path: 'src/a.ts', tool: 'Edit' })}\n`,
  )
  const r = runHook(
    GUARD,
    ['prewrite'],
    writePayload(root, join(root, '.claude/worktrees/wt-demo/src/a.ts')),
    { WORKTREE_LOG_DIR: dir },
  )
  strictEqual(r.stdout, '')
  cleanupRoot(root)
})
test('并发改动硬门：remind 档只提醒不拦', () => {
  const dir = setup()
  const root = freshRoot()
  writeFileSync(
    join(dir, 'worktree-file-changes.jsonl'),
    `${JSON.stringify({ timestamp: new Date().toISOString(), session_id: 'other-session', file_path: 'src/other.ts', tool: 'Edit' })}\n`,
  )
  const r = runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), {
    WORKTREE_LOG_DIR: dir,
    WORKTREE_CONCURRENCY_MODE: 'remind',
  })
  const out = JSON.parse(r.stdout).hookSpecificOutput
  ok(out.additionalContext.includes('正在本仓写文件'), out.additionalContext)
  ok(out.permissionDecision !== 'deny')
  cleanupRoot(root)
})
test('并发改动硬门：off 档静默', () => {
  const dir = setup()
  const root = freshRoot()
  writeFileSync(
    join(dir, 'worktree-file-changes.jsonl'),
    `${JSON.stringify({ timestamp: new Date().toISOString(), session_id: 'other-session', file_path: 'src/other.ts', tool: 'Edit' })}\n`,
  )
  const r = runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), {
    WORKTREE_LOG_DIR: dir,
    WORKTREE_CONCURRENCY_MODE: 'off',
  })
  strictEqual(r.stdout, '')
  cleanupRoot(root)
})
test('并发改动硬门：回一条用户消息后重新授权放行', () => {
  const dir = setup()
  const root = freshRoot()
  const env = { WORKTREE_LOG_DIR: dir }
  const d = join(dir, 'sessions', '20261206000001')
  mkdirSync(d, { recursive: true })
  writeFileSync(
    join(d, 'worktree-state.json'),
    JSON.stringify({
      updated_at: new Date().toISOString(),
      session_id: 'aaaa-planning',
      failure_signatures: {},
      changed_files: [],
      last_prompt: '',
      context: null,
    }),
  )
  // 写入证据（改动流）：纯活动只提醒，有写入才 deny
  writeFileSync(
    join(dir, 'worktree-file-changes.jsonl'),
    `${JSON.stringify({ timestamp: new Date().toISOString(), session_id: 'aaaa-planning', file_path: 'src/other.ts', tool: 'Edit' })}\n`,
  )
  const blocked = runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), env)
  strictEqual(JSON.parse(blocked.stdout).hookSpecificOutput.permissionDecision, 'deny')
  runHook(
    GUARD,
    ['prompt'],
    { hook_event_name: 'UserPromptSubmit', session_id: sid('x'), cwd: root, prompt: '对方结束了' },
    env,
  )
  const allowed = runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), env)
  strictEqual(allowed.stdout, '')
  cleanupRoot(root)
})

// ── 人介入重置 / 清理 / 静默红线 ──────────────────────────────────────────────
test('状态更新后锁文件已释放（process.exit 也不遗留）', () => {
  const dir = setup()
  runHook(GUARD, ['failure'], failPayload('npm test', 'Exit code 1\nx'), {
    WORKTREE_LOG_DIR: dir,
    GUARDIAN_LOOP_THRESHOLD: '3',
  })
  ok(!existsSync(`${statePath(dir, sid('x'))}.lock`), '锁文件应已清理')
})

// ── 跨进程状态锁 ─────────────────────────────────────────────────────────────
test('acquireLock：独占获取 + 释放 + 陈旧锁清理', () => {
  const dir = setup()
  const lock = join(dir, 'state.json.lock')
  const fd = acquireLock(lock, 0)
  ok(fd !== null, '首次获取应成功')
  strictEqual(acquireLock(lock, 0), null, '锁被持有时不应再获取')
  releaseLock(fd, lock)
  ok(!existsSync(lock), '释放后锁文件应删除')
  writeFileSync(lock, '')
  utimesSync(lock, new Date(Date.now() - 5000), new Date(Date.now() - 5000))
  const fd2 = acquireLock(lock, 50)
  ok(fd2 !== null, '陈旧锁应被清理后获取')
  releaseLock(fd2, lock)
})
test('withLock：临界区执行；争用超时仍执行并标记未获取', () => {
  const dir = setup()
  const file = join(dir, 's.json')
  let ran = 0
  const first = withLock(file, () => (ran += 1), 0)
  strictEqual(first.acquired, true)
  strictEqual(ran, 1)
  ok(!existsSync(`${file}.lock`), '临界区结束应释放锁')
  writeFileSync(`${file}.lock`, '')
  const second = withLock(file, () => (ran += 1), 0)
  strictEqual(second.acquired, false, '锁被占用时仍执行，但标记未获取')
  strictEqual(ran, 2)
  rmSync(`${file}.lock`, { force: true })
})
test('WORKTREE_LOG=off 不落盘，写门照常工作', () => {
  const dir = setup()
  const proj = mkGitRepo()
  dirs.push(proj)
  const env = { WORKTREE_LOG_DIR: dir, WORKTREE_LOG: 'off', WORKTREE_MAIN_CHECKOUT_MODE: 'deny' }
  const r = runHook(GUARD, ['prewrite'], writePayload(proj, join(proj, 'src/new.ts')), env)
  ok(r.stdout.includes('主工作区'), '关日志不关写门')
  ok(streamPath(dir, sid('x')) === null, 'off 模式不应写流水')
  ok(!existsSync(join(dir, 'worktree-hook-errors.jsonl')), 'off 模式不应写异常留痕')
})
test('prewrite：交接目录文件豁免并留痕 handoff-write', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-handoff-write-'))
  dirs.push(proj)
  const file = join(proj, '.claude', 'handoff', 'handoff-new.md')
  const r = runHook(GUARD, ['prewrite'], writePayload(proj, file), { WORKTREE_LOG_DIR: dir })
  strictEqual(r.code, 0)
  strictEqual(r.stdout, '', '交接文件不应进改动记录')
  const log = readFileSync(streamPath(dir, 'sid-x'), 'utf8')
  ok(log.includes('handoff-write'), `应留痕 handoff-write：${log}`)
})

// ── PreToolUse：交付/规格工作空间租约 ─────────────────────────────────────────────────────
const deliveryFile = (proj) => join(proj, '.claude', 'delivery', 'd1', 'INTENT.md')

test('lease：他人持有时提醒，同会话续租不换代', () => {
  const dir = setup()
  const proj = mkHomeProject('.guardian-lease-remind-')
  dirs.push(proj)
  const file = deliveryFile(proj)
  const a = runHook(
    GUARD,
    ['prewrite'],
    writePayload(proj, file, { session_id: sid('a') }),
    pcEnv(dir),
  )
  strictEqual(a.code, 0)
  strictEqual(a.stdout, '', '首次写入不应提醒')
  const again = runHook(
    GUARD,
    ['prewrite'],
    writePayload(proj, file, { session_id: sid('a') }),
    pcEnv(dir),
  )
  strictEqual(again.stdout, '', '同一会话续租不应提醒')
  const b = runHook(
    GUARD,
    ['prewrite'],
    writePayload(proj, file, { session_id: sid('b') }),
    pcEnv(dir),
  )
  const text = JSON.parse(b.stdout).hookSpecificOutput.additionalContext
  ok(text.includes('另一个会话写入'), text)
  ok(text.includes('sid-a'), text)
  const leases = JSON.parse(readFileSync(join(dir, 'worktree-lease-state.json'), 'utf8'))
  strictEqual(leases['delivery:d1'].fence, 1, '续租不应递增 fence')
  strictEqual(leases['delivery:d1'].by, sid('a'))
})

test('lease：deny 档拒绝他人写入', () => {
  const dir = setup()
  const proj = mkHomeProject('.guardian-lease-deny-')
  dirs.push(proj)
  const file = deliveryFile(proj)
  runHook(GUARD, ['prewrite'], writePayload(proj, file, { session_id: sid('a') }), pcEnv(dir))
  const b = runHook(GUARD, ['prewrite'], writePayload(proj, file, { session_id: sid('b') }), {
    WORKTREE_LOG_DIR: dir,
    WORKTREE_LEASE_MODE: 'deny',
  })
  const out = JSON.parse(b.stdout).hookSpecificOutput
  strictEqual(out.permissionDecision, 'deny')
  ok(out.permissionDecisionReason.includes('另一个会话写入'), out.permissionDecisionReason)
})

test('lease：off 档跳过判定', () => {
  const dir = setup()
  const proj = mkHomeProject('.guardian-lease-off-')
  dirs.push(proj)
  const file = deliveryFile(proj)
  runHook(GUARD, ['prewrite'], writePayload(proj, file, { session_id: sid('a') }), pcEnv(dir))
  const b = runHook(GUARD, ['prewrite'], writePayload(proj, file, { session_id: sid('b') }), {
    WORKTREE_LOG_DIR: dir,
    WORKTREE_LEASE_MODE: 'off',
  })
  strictEqual(b.code, 0)
  ok(!b.stdout.includes('release delivery:d1'), `off 档不应给租约接管提示：${b.stdout}`)
  // 并发改动硬门独立于 lease 档位（a 刚写过 → b 命中并发 deny 是另一维度的合法行为）；
  // 这里只验证 off 档不出租约接管文案，并发门有自己的档位开关。
})

test('lease：过期接管 fence 递增，旧会话迟到写入收到冲突', () => {
  const dir = setup()
  const proj = mkHomeProject('.guardian-lease-takeover-')
  dirs.push(proj)
  const file = deliveryFile(proj)
  const old = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  writeFileSync(
    join(dir, 'worktree-lease-state.json'),
    JSON.stringify({
      'delivery:d1': { by: 'sid-old', since: old, renewed: old, fence: 3 },
    }),
  )
  const b = runHook(
    GUARD,
    ['prewrite'],
    writePayload(proj, file, { session_id: sid('b') }),
    pcEnv(dir),
  )
  strictEqual(b.stdout, '', '过期接管应直接放行')
  let leases = JSON.parse(readFileSync(join(dir, 'worktree-lease-state.json'), 'utf8'))
  strictEqual(leases['delivery:d1'].by, sid('b'))
  strictEqual(leases['delivery:d1'].fence, 4, '接管应递增 fence')
  const late = runHook(
    GUARD,
    ['prewrite'],
    writePayload(proj, file, { session_id: 'sid-old' }),
    pcEnv(dir),
  )
  ok(JSON.parse(late.stdout).hookSpecificOutput.additionalContext.includes('另一个会话写入'))
})

// ── 子代理上下文水位（subguard / subagent）──────────────────────────────────────
/** 在 dir 下按 host 布局造主 transcript 与子代理 transcript，返回两路径。 */
function writeSubagentTranscript(dir, sidTag, agentId, tokens, opts = {}) {
  const main = join(dir, `${sidTag}.jsonl`)
  const sub = join(dir, sidTag, 'subagents', `agent-${agentId}.jsonl`)
  mkdirSync(join(dir, sidTag, 'subagents'), { recursive: true })
  writeFileSync(
    main,
    JSON.stringify({ type: 'user', message: { role: 'user', content: 'main' } }) + '\n',
  )
  const lines = [JSON.stringify({ type: 'user', message: { role: 'user', content: 'task' } })]
  if (opts.compactPreTokens) {
    lines.push(
      JSON.stringify({
        type: 'system',
        subtype: 'compact_boundary',
        compactMetadata: { trigger: 'auto', preTokens: opts.compactPreTokens },
      }),
    )
  }
  lines.push(
    JSON.stringify({
      type: 'assistant',
      message: {
        role: 'assistant',
        model: opts.model || 'claude-test',
        usage: {
          input_tokens: 10,
          cache_creation_input_tokens: 0,
          cache_read_input_tokens: Math.max(0, tokens - 10),
        },
      },
    }),
  )
  writeFileSync(sub, lines.join('\n') + '\n')
  return { main, sub }
}

function subagentToolPayload(files, agentId, agentType, toolName, extra = {}) {
  return {
    hook_event_name: 'PreToolUse',
    session_id: sid('sub'),
    cwd: process.cwd(),
    transcript_path: files.main,
    agent_id: agentId,
    agent_type: agentType,
    tool_name: toolName,
    tool_input: { file_path: 'x' },
    ...extra,
  }
}

function subagentStopPayload(files, agentId, agentType, extra = {}) {
  return {
    hook_event_name: 'SubagentStop',
    session_id: sid('sub'),
    cwd: process.cwd(),
    transcript_path: files.main,
    agent_id: agentId,
    agent_type: agentType,
    agent_transcript_path: files.sub,
    stop_hook_active: false,
    last_assistant_message: 'done',
    ...extra,
  }
}

