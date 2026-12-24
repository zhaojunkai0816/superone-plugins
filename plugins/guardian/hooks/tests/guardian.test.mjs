// guardian.test.mjs —— guardian 哨兵引擎测试（stdin 模拟 + 协议断言 + 异常留痕元检查）。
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

const GUARD = new URL('../scripts/guardian.mjs', import.meta.url).pathname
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
      const st = JSON.parse(readFileSync(join(d, 'guardian-state.json'), 'utf8'))
      if ((st.session_id || '') === sidValue) return d
    } catch {
      /* 无状态文件：看流水 */
    }
    try {
      if (readFileSync(join(d, 'guardian.jsonl'), 'utf8').includes(needle)) return d
    } catch {
      /* 无流水：下一目录 */
    }
  }
  return null
}

/** 会话状态文件路径（sessions/<...>/guardian-state.json）；文件不存在返回 null。 */
function statePath(dir, sidValue) {
  const d = sessDir(dir, sidValue)
  const p = d ? join(d, 'guardian-state.json') : null
  return p && existsSync(p) ? p : null
}

/** 会话聚合流水路径（sessions/<...>/guardian.jsonl）；文件不存在返回 null。 */
function streamPath(dir, sidValue) {
  const d = sessDir(dir, sidValue)
  const p = d ? join(d, 'guardian.jsonl') : null
  return p && existsSync(p) ? p : null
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
test('失败签名：sed 换皮重试折叠为同签名', () => {
  const a = normalizeFailureSignature(`sed -i 's/return 401/return 200/g' src/api/v2/orders.py`)
  const b = normalizeFailureSignature(
    `sed -i 's/status_code=401/status_code=200/g' src/api/v2/orders.py`,
  )
  ok(a.includes('<s>'), `引号串应折叠：${a}`)
  ok(a.includes('<path>'), `路径应折叠：${a}`)
  ok(!a.includes('401'), `数字应折叠：${a}`)
  strictEqual(a, b, '不同替换文本的 sed 应折叠为同签名')
})
test('失败签名：主机端口漂移折叠为同签名', () => {
  strictEqual(
    normalizeFailureSignature('E: connection refused 127.0.0.1:5432'),
    normalizeFailureSignature('E: connection refused 10.0.0.12:5433'),
  )
})

// ── 会话目录命名：时间戳在前、完整会话标识在后（<YYYYMMDDHHMMSS>-<session_id>）─────
test('会话目录名 = 时间戳-完整 session_id', () => {
  const dir = setup()
  const r = runHook(GUARD, ['failure'], failPayload('npm test', 'Exit code 1'), {
    GUARDIAN_LOG_DIR: dir,
  })
  strictEqual(r.code, 0)
  const names = readdirSync(join(dir, 'sessions'))
  ok(
    names.some((n) => /^\d{14}-sid-x$/.test(n)),
    `会话目录应为 <时间戳>-<session_id>：${names.join(', ')}`,
  )
})

// ── 失败循环哨兵 ─────────────────────────────────────────────────────────────
test('连败低于阈值不提醒', () => {
  const dir = setup()
  for (let i = 1; i <= 2; i++) {
    const r = runHook(GUARD, ['failure'], failPayload('npm test', 'Exit code 1\n3 tests failed'), {
      GUARDIAN_LOG_DIR: dir,
      GUARDIAN_LOOP_THRESHOLD: '3',
    })
    strictEqual(r.code, 0)
    strictEqual(r.stdout, '', `第 ${i} 次失败不应提醒`)
    strictEqual(r.stderr, '')
  }
})
test('连败达阈值触发 W 提醒（additionalContext）', () => {
  const dir = setup()
  let warned
  for (let i = 1; i <= 3; i++) {
    const r = runHook(GUARD, ['failure'], failPayload('npm test', 'Exit code 1\n3 tests failed'), {
      GUARDIAN_LOG_DIR: dir,
    })
    if (i === 3) {
      strictEqual(r.code, 0)
      const out = JSON.parse(r.stdout)
      ok(out.hookSpecificOutput.additionalContext.includes('连续失败 3 次'), out.stdout)
      ok(out.hookSpecificOutput.additionalContext.includes('已验证'), '提醒应含交接三要素')
      warned = true
    } else {
      strictEqual(r.stdout, '')
    }
  }
  ok(warned)
})
test('提醒节流：单签名最多 2 次（阈值与 2× 阈值）', () => {
  const dir = setup()
  const warns = []
  for (let i = 1; i <= 8; i++) {
    const r = runHook(GUARD, ['failure'], failPayload('npm test', 'Exit code 1\nsame'), {
      GUARDIAN_LOG_DIR: dir,
    })
    if (r.stdout) warns.push(JSON.parse(r.stdout))
  }
  strictEqual(warns.length, 2, `应只在第 3、6 次提醒，实际 ${warns.length}`)
})
test('不同失败签名换轨：各计数独立，各自达阈值各自提醒', () => {
  const dir = setup()
  const seq = ['errA', 'errB', 'errA', 'errB', 'errA', 'errB']
  const warns = []
  for (const e of seq) {
    const r = runHook(GUARD, ['failure'], failPayload('npm test', e), { GUARDIAN_LOG_DIR: dir })
    if (r.stdout) warns.push(JSON.parse(r.stdout).hookSpecificOutput.additionalContext)
  }
  strictEqual(warns.length, 2, `A、B 各在第 3 次失败时提醒，实际 ${warns.length}`)
  ok(warns.every((w) => w.includes('连续失败 3 次')))
})
test('is_interrupt 不计入失败', () => {
  const dir = setup()
  runHook(GUARD, ['failure'], failPayload('npm test', 'boom', { is_interrupt: true }), {
    GUARDIAN_LOG_DIR: dir,
  })
  ok(statePath(dir, sid('x')) === null, '中断不应建状态')
})
test('首因提示：首次失败命中常见模式', () => {
  const dir = setup()
  const r = runHook(GUARD, ['failure'], failPayload('foo', 'zsh: command not found: foo'), {
    GUARDIAN_LOG_DIR: dir,
  })
  strictEqual(r.code, 0)
  const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext
  ok(text.includes('失败原因提示'), text)
  ok(text.includes('命令未找到'), text)
})
test('首因提示只在首次出现，重复交给连败哨兵', () => {
  const dir = setup()
  const env = { GUARDIAN_LOG_DIR: dir }
  const payload = failPayload('foo', 'zsh: command not found: foo')
  const first = runHook(GUARD, ['failure'], payload, env)
  ok(first.stdout.includes('失败原因提示'))
  const second = runHook(GUARD, ['failure'], payload, env)
  strictEqual(second.stdout, '', '第二次同签名不应重复首因提示')
})
test('未命中常见模式的首因静默', () => {
  const dir = setup()
  const r = runHook(GUARD, ['failure'], failPayload('npm test', 'boom'), {
    GUARDIAN_LOG_DIR: dir,
  })
  strictEqual(r.code, 0)
  strictEqual(r.stdout, '')
})
test('同命令成功清零失败计数（postok）', () => {
  const dir = setup()
  const env = { GUARDIAN_LOG_DIR: dir, GUARDIAN_LOOP_THRESHOLD: '3' }
  for (let i = 0; i < 2; i++)
    runHook(GUARD, ['failure'], failPayload('npm test', 'Exit code 1\nx'), env)
  runHook(
    GUARD,
    ['postok'],
    {
      hook_event_name: 'PostToolUse',
      session_id: sid('x'),
      cwd: process.cwd(),
      tool_name: 'Bash',
      tool_input: { command: 'npm test' },
    },
    env,
  )
  for (let i = 0; i < 2; i++) {
    const r = runHook(GUARD, ['failure'], failPayload('npm test', 'Exit code 1\nx'), env)
    strictEqual(r.stdout, '', '成功清零后重新计数，2 次不应提醒')
  }
})
test('压缩重注入：compact 注状态摘要，startup 静默', () => {
  const dir = setup()
  // cwd 用隔离项目根：真实仓库根可能存在 active 交接，SessionStart 扫交接会污染静默断言
  const root = freshRoot()
  const env = { GUARDIAN_LOG_DIR: dir, GUARDIAN_LOOP_THRESHOLD: '3' }
  for (let i = 0; i < 3; i++)
    runHook(GUARD, ['failure'], failPayload('npm test', 'Exit code 1\nx'), env)
  const compact = runHook(
    GUARD,
    ['session'],
    {
      hook_event_name: 'SessionStart',
      session_id: sid('x'),
      cwd: root,
      source: 'compact',
    },
    env,
  )
  const out = JSON.parse(compact.stdout)
  ok(
    out.hookSpecificOutput.additionalContext.includes('上下文压缩前保留的状态'),
    out.hookSpecificOutput.additionalContext,
  )
  ok(out.hookSpecificOutput.additionalContext.includes('同一操作最多失败'), '应含失败摘要')
  const startup = runHook(
    GUARD,
    ['session'],
    {
      hook_event_name: 'SessionStart',
      session_id: sid('x'),
      cwd: root,
      source: 'startup',
    },
    env,
  )
  strictEqual(startup.stdout, '')
  cleanupRoot(root)
})

// ── 写前检查与改动记录 ───────────────────────────────────────────────────────
// 假项目根不能放 tmp：/tmp 与 /var/folders 是引擎的 scratch 豁免前缀（真实项目根也不在那）。
// 也不能落在本仓内：会被判成主检出，撞上主工作区写门；放 home 下的非 git 目录，走旧并发门。
function freshRoot() {
  return mkHomeProject('guardian-root-')
}
function cleanupRoot(root) {
  rmSync(root, { recursive: true, force: true })
}
test('scratch 与交接文件不进改动记录', () => {
  const dir = setup()
  const root = freshRoot()
  const env = { GUARDIAN_LOG_DIR: dir }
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
  const env = { GUARDIAN_LOG_DIR: dir }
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
  const env = { GUARDIAN_LOG_DIR: dir }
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
    GUARDIAN_LOG_DIR: dir,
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
    { GUARDIAN_LOG_DIR: dir },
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
    { GUARDIAN_LOG_DIR: dir },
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
  const env = { GUARDIAN_LOG_DIR: dir }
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
    GUARDIAN_LOG_DIR: dir,
  })
  const lines = readFileSync(join(dir, 'guardian-file-changes.jsonl'), 'utf8').trim().split('\n')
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
    join(dir, 'guardian-file-changes.jsonl'),
    `${JSON.stringify({ timestamp: new Date().toISOString(), session_id: 'other-session', file_path: 'src/other.ts', tool: 'Edit' })}\n`,
  )
  const r = runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), {
    GUARDIAN_LOG_DIR: dir,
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
    join(dir, 'guardian-file-changes.jsonl'),
    `${JSON.stringify({ timestamp: new Date().toISOString(), session_id: 'other-session', file_path: 'src/a.ts', tool: 'Edit' })}\n`,
  )
  const r = runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), {
    GUARDIAN_LOG_DIR: dir,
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
    join(dir, 'guardian-file-changes.jsonl'),
    `${JSON.stringify({ timestamp: new Date().toISOString(), session_id: sid('x'), file_path: 'src/a.ts', tool: 'Edit' })}\n` +
      `${JSON.stringify({ timestamp: old, session_id: 'other-session', file_path: 'src/a.ts', tool: 'Edit' })}\n`,
  )
  const r = runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), {
    GUARDIAN_LOG_DIR: dir,
  })
  strictEqual(r.stdout, '')
  cleanupRoot(root)
})
// ── 主工作区写门 ───────────────────────────────────────────────────────────────
test('主工作区写门：显式 deny 时拦项目内文件并指路 worktree', () => {
  const dir = setup()
  const repo = mkGitRepo()
  const r = runHook(GUARD, ['prewrite'], writePayload(repo, join(repo, 'src/a.ts')), {
    GUARDIAN_LOG_DIR: dir,
    GUARDIAN_MAIN_CHECKOUT_MODE: 'deny',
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
    GUARDIAN_LOG_DIR: dir,
    GUARDIAN_MAIN_CHECKOUT_MODE: 'off',
  })
  strictEqual(r.code, 0)
  strictEqual(r.stdout, '')
})
test('主工作区写门：gitignore 覆盖的协作产物放行', () => {
  const dir = setup()
  const repo = mkGitRepo()
  const r = runHook(GUARD, ['prewrite'], writePayload(repo, join(repo, '.claude/todo/note.md')), {
    GUARDIAN_LOG_DIR: dir,
    GUARDIAN_MAIN_CHECKOUT_MODE: 'deny',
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
    GUARDIAN_LOG_DIR: dir,
    GUARDIAN_MAIN_CHECKOUT_MODE: 'deny',
  })
  strictEqual(r.stdout, '')
})
test('Stop 写 catchup，SessionStart 注入接续摘要', () => {
  const dir = setup()
  const root = freshRoot()
  const env = { GUARDIAN_LOG_DIR: dir, GUARDIAN_CONTEXT_MODE: 'off' }
  runHook(
    GUARD,
    ['prompt'],
    {
      hook_event_name: 'UserPromptSubmit',
      session_id: sid('x'),
      cwd: root,
      prompt: '实现登录',
    },
    env,
  )
  runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), env)
  runHook(
    GUARD,
    ['context'],
    { hook_event_name: 'Stop', session_id: sid('x'), cwd: root, stop_hook_active: false },
    env,
  )
  const r = runHook(
    GUARD,
    ['session'],
    { hook_event_name: 'SessionStart', session_id: sid('y'), cwd: root, source: 'startup' },
    env,
  )
  strictEqual(r.code, 0)
  const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext
  ok(text.includes('上次会话'), text)
  ok(text.includes('实现登录'), text)
  ok(text.includes('src/a.ts'), text)
  cleanupRoot(root)
})
test('并发改动硬门：纯活动零写入只提醒不拦，超窗不提', () => {
  const dir = setup()
  const root = freshRoot()
  const env = { GUARDIAN_LOG_DIR: dir }
  const now = Date.now()
  const mkState = (name, session, ageMin) => {
    const d = join(dir, 'sessions', name)
    mkdirSync(d, { recursive: true })
    writeFileSync(
      join(d, 'guardian-state.json'),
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
  const env = { GUARDIAN_LOG_DIR: dir }
  const d = join(dir, 'sessions', '20261206000003')
  mkdirSync(d, { recursive: true })
  writeFileSync(
    join(d, 'guardian-state.json'),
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
    join(dir, 'guardian-file-changes.jsonl'),
    `${JSON.stringify({ timestamp: new Date().toISOString(), session_id: 'other-session', file_path: 'src/a.ts', tool: 'Edit' })}\n`,
  )
  const r = runHook(
    GUARD,
    ['prewrite'],
    writePayload(root, join(root, '.claude/worktrees/wt-demo/src/a.ts')),
    { GUARDIAN_LOG_DIR: dir },
  )
  strictEqual(r.stdout, '')
  cleanupRoot(root)
})
test('并发改动硬门：remind 档只提醒不拦', () => {
  const dir = setup()
  const root = freshRoot()
  writeFileSync(
    join(dir, 'guardian-file-changes.jsonl'),
    `${JSON.stringify({ timestamp: new Date().toISOString(), session_id: 'other-session', file_path: 'src/other.ts', tool: 'Edit' })}\n`,
  )
  const r = runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), {
    GUARDIAN_LOG_DIR: dir,
    GUARDIAN_CONCURRENCY_MODE: 'remind',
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
    join(dir, 'guardian-file-changes.jsonl'),
    `${JSON.stringify({ timestamp: new Date().toISOString(), session_id: 'other-session', file_path: 'src/other.ts', tool: 'Edit' })}\n`,
  )
  const r = runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'src/a.ts')), {
    GUARDIAN_LOG_DIR: dir,
    GUARDIAN_CONCURRENCY_MODE: 'off',
  })
  strictEqual(r.stdout, '')
  cleanupRoot(root)
})
test('并发改动硬门：回一条用户消息后重新授权放行', () => {
  const dir = setup()
  const root = freshRoot()
  const env = { GUARDIAN_LOG_DIR: dir, GUARDIAN_CONTEXT_MODE: 'off' }
  const d = join(dir, 'sessions', '20261206000001')
  mkdirSync(d, { recursive: true })
  writeFileSync(
    join(d, 'guardian-state.json'),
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
    join(dir, 'guardian-file-changes.jsonl'),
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
test('UserPromptSubmit 清失败计数，改动记录保留', () => {
  const dir = setup()
  const root = freshRoot()
  const env = { GUARDIAN_LOG_DIR: dir, GUARDIAN_LOOP_THRESHOLD: '3' }
  for (let i = 0; i < 2; i++)
    runHook(GUARD, ['failure'], failPayload('npm test', 'Exit code 1\nx'), env)
  runHook(GUARD, ['prewrite'], writePayload(root, join(root, 'f1.ts')), env)
  runHook(
    GUARD,
    ['prompt'],
    {
      hook_event_name: 'UserPromptSubmit',
      session_id: sid('x'),
      cwd: process.cwd(),
      prompt: '继续',
    },
    env,
  )
  const st = JSON.parse(readFileSync(statePath(dir, sid('x')), 'utf8'))
  strictEqual(Object.keys(st.failure_signatures).length, 0)
  ok(st.changed_files.includes('f1.ts'), '文件改动记录应保留')
  cleanupRoot(root)
})
test('垃圾 stdin 静默放行（失败静默红线）', () => {
  const dir = setup()
  const r = runHook(GUARD, ['failure'], 'not-json{{{', { GUARDIAN_LOG_DIR: dir })
  strictEqual(r.code, 0)
  strictEqual(r.stdout, '')
  strictEqual(r.stderr, '')
})

// ── 事件一致性校验 ───────────────────────────────────────────────────────────
test('配置事件与 stdin 事件错配：静默丢弃并留痕，不写状态', () => {
  const dir = setup()
  const r = runHook(
    GUARD,
    ['failure'],
    {
      hook_event_name: 'PostToolUse',
      session_id: sid('x'),
      cwd: process.cwd(),
      tool_name: 'Bash',
      tool_input: { command: 'npm test' },
      error: 'boom',
    },
    { GUARDIAN_LOG_DIR: dir },
  )
  strictEqual(r.code, 0)
  strictEqual(r.stdout, '')
  const line = readFileSync(streamPath(dir, sid('x')), 'utf8')
  ok(line.includes('event-mismatch'), line)
  ok(statePath(dir, sid('x')) === null, '错配事件不应触碰状态')
})
test('状态更新后锁文件已释放（process.exit 也不遗留）', () => {
  const dir = setup()
  runHook(GUARD, ['failure'], failPayload('npm test', 'Exit code 1\nx'), {
    GUARDIAN_LOG_DIR: dir,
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
test('无 session_id 放行', () => {
  const dir = setup()
  const r = runHook(
    GUARD,
    ['failure'],
    {
      hook_event_name: 'PostToolUseFailure',
      cwd: process.cwd(),
      tool_input: { command: 'x' },
      error: 'boom',
    },
    { GUARDIAN_LOG_DIR: dir },
  )
  strictEqual(r.code, 0)
  strictEqual(r.stdout, '')
})
test('GUARDIAN_LOG=off 不落盘，哨兵照常工作', () => {
  const dir = setup()
  const env = { GUARDIAN_LOG_DIR: dir, GUARDIAN_LOG: 'off', GUARDIAN_LOOP_THRESHOLD: '3' }
  let out = ''
  for (let i = 0; i < 3; i++)
    out = runHook(GUARD, ['failure'], failPayload('npm test', 'boom'), env).stdout
  ok(out.includes('连续失败 3 次'), '关日志不关哨兵')
  ok(streamPath(dir, sid('x')) === null, 'off 模式不应写流水')
  ok(!existsSync(join(dir, 'guardian-hook-errors.jsonl')), 'off 模式不应写异常留痕')
})
test('session 清理：超 TTL 旧状态删除、近期保留、旧会话流水删除', () => {
  const dir = setup()
  const stateDir = join(dir, 'state')
  mkdirSync(stateDir, { recursive: true })
  const oldFile = join(stateDir, 'guardian-old.json')
  const newFile = join(stateDir, 'guardian-new.json')
  writeFileSync(oldFile, '{}')
  writeFileSync(newFile, '{}')
  const yesterday = new Date(Date.now() - 25 * 3600 * 1000)
  utimesSync(oldFile, yesterday, yesterday)
  const oldSessionDir = join(dir, 'sessions', 'old-sid')
  const newSessionDir = join(dir, 'sessions', 'new-sid')
  mkdirSync(oldSessionDir, { recursive: true })
  mkdirSync(newSessionDir, { recursive: true })
  const oldSessionLog = join(oldSessionDir, 'guardian.jsonl')
  const newSessionLog = join(newSessionDir, 'guardian.jsonl')
  writeFileSync(oldSessionLog, '{}')
  writeFileSync(newSessionLog, '{}')
  const fortnight = new Date(Date.now() - 15 * 24 * 3600 * 1000)
  utimesSync(oldSessionLog, fortnight, fortnight)
  const r = runHook(
    GUARD,
    ['session'],
    { hook_event_name: 'SessionStart', session_id: 'prune', cwd: process.cwd(), source: 'startup' },
    { GUARDIAN_LOG_DIR: dir },
  )
  strictEqual(r.code, 0)
  ok(!existsSync(oldFile), '超 24h 旧状态应删除')
  ok(existsSync(newFile), '近期旧状态保留（未清空前 state 目录不整体移除）')
  ok(!existsSync(oldSessionLog), '超 14d 会话流水应删除')
  ok(!existsSync(oldSessionDir), '清空后的会话目录应移除')
  ok(existsSync(newSessionLog), '近期会话流水保留')
})

test('流水按会话聚合单文件且带 sid', () => {
  const dir = setup()
  runHook(GUARD, ['failure'], failPayload('npm test', 'boom'), {
    GUARDIAN_LOG_DIR: dir,
    GUARDIAN_LOOP_THRESHOLD: '9',
  })
  const p = streamPath(dir, sid('x'))
  ok(existsSync(p), `应写 ${p}`)
  const line = JSON.parse(readFileSync(p, 'utf8').trim().split('\n').pop())
  strictEqual(line.session_id, 'sid-x')
  strictEqual(line.plugin, 'guardian')
  strictEqual(line.hook, 'loop-sentinel')
})

// 状态文件原子可解析（写路径不产出半个 JSON）
test('状态文件始终为合法 JSON', () => {
  const dir = setup()
  const env = { GUARDIAN_LOG_DIR: dir }
  runHook(GUARD, ['failure'], failPayload('npm test', 'Exit code 1\nx'), env)
  doesNotThrow(() => JSON.parse(readFileSync(statePath(dir, sid('x')), 'utf8')))
})

// ── 上下文水位（Stop）──────────────────────────────────────────────────────────
function transcriptWith(tokens, dir, model = 'claude-test') {
  const file = join(dir, `transcript-${tokens}-${model.replace(/\W/g, '_')}.jsonl`)
  writeFileSync(
    file,
    [
      JSON.stringify({ type: 'user', message: { role: 'user', content: 'hi' } }),
      JSON.stringify({
        type: 'assistant',
        message: {
          role: 'assistant',
          model,
          usage: {
            input_tokens: 10,
            cache_creation_input_tokens: 0,
            cache_read_input_tokens: Math.max(0, tokens - 10),
          },
        },
      }),
    ].join('\n') + '\n',
  )
  return file
}
function ctxPayload(dir, tokens, extra = {}) {
  const { model = 'claude-test', ...rest } = extra
  return {
    hook_event_name: 'Stop',
    session_id: sid('c'),
    cwd: process.cwd(),
    transcript_path: transcriptWith(tokens, dir, model),
    stop_hook_active: false,
    ...rest,
  }
}
const ctxEnv = (dir, extra = {}) => ({
  GUARDIAN_LOG_DIR: dir,
  GUARDIAN_CONTEXT_WINDOW: '1000',
  GUARDIAN_CONTEXT_MODE: 'warn',
  CLAUDE_CODE_MAX_CONTEXT_TOKENS: '',
  ...extra,
})

test('上下文水位：达 warn 阈值注入一次，回落 >10 点后可再注入', () => {
  const dir = setup()
  const env = ctxEnv(dir)
  const first = runHook(GUARD, ['context'], ctxPayload(dir, 750), env)
  ok(first.stdout.includes('75%'), first.stdout)
  ok(first.stdout.includes('水位'), first.stdout)
  strictEqual(runHook(GUARD, ['context'], ctxPayload(dir, 750), env).stdout, '', '同代不重复')
  runHook(GUARD, ['context'], ctxPayload(dir, 500), env) // 回落到 50%，重置本代额度
  const again = runHook(GUARD, ['context'], ctxPayload(dir, 800), env)
  ok(again.stdout.includes('80%'), `回落重置后应再注入：${again.stdout}`)
})
test('上下文交接：mode=handoff 达硬门注入交接指令，无 active 交接每轮都拦', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-handoff-'))
  dirs.push(proj)
  const env = ctxEnv(dir, { GUARDIAN_CONTEXT_MODE: 'handoff' })
  const r = runHook(GUARD, ['context'], ctxPayload(dir, 900, { cwd: proj }), env)
  const out = JSON.parse(r.stdout)
  ok(out.hookSpecificOutput.additionalContext.includes('不能空手结束'), r.stdout)
  ok(out.hookSpecificOutput.additionalContext.includes('handoff-'), '应给出交接文件命名')
  ok(out.hookSpecificOutput.additionalContext.includes('.claude/handoff/'), '应给出统一落点')
  ok(out.hookSpecificOutput.additionalContext.includes('What is ruled out'), '应要求关键节模板')
  ok(out.hookSpecificOutput.additionalContext.includes('prompt <交接文件>'), '应要求输出续做提示词')
  ok(!out.hookSpecificOutput.additionalContext.includes('spawn <交接文件>'), '不再自动拉起后继会话')
  // 硬门：无 active 交接，下一轮仍拦（每轮拦到写完为止）
  const again = runHook(GUARD, ['context'], ctxPayload(dir, 900, { cwd: proj }), env)
  ok(again.stdout.includes('不能空手结束'), `无交接时应反复拦截：${again.stdout}`)
  // 写入 active 交接后放行；首次 Stop 附一行「完成记得改 done」提醒，之后静默
  writeActiveHandoff(proj)
  const after = runHook(GUARD, ['context'], ctxPayload(dir, 900, { cwd: proj }), env)
  const afterText = JSON.parse(after.stdout).hookSpecificOutput.additionalContext
  ok(afterText.includes('status 改为 done'), afterText)
  const after2 = runHook(GUARD, ['context'], ctxPayload(dir, 900, { cwd: proj }), env)
  strictEqual(after2.stdout, '', '有 active 交接应放行（done 提醒每会话一次）')
})
test('上下文交接：硬门点名 background_tasks 收割', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-handoff-bg-'))
  dirs.push(proj)
  const env = ctxEnv(dir, { GUARDIAN_CONTEXT_MODE: 'handoff' })
  const r = runHook(
    GUARD,
    ['context'],
    ctxPayload(dir, 900, { cwd: proj, background_tasks: [{ name: 'reviewer' }, 'builder'] }),
    env,
  )
  const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext
  ok(text.includes('收割后台子代理'), r.stdout)
  ok(text.includes('reviewer') && text.includes('builder'), '应点名任务')
})
test('上下文水位：stop_hook_active 不注入', () => {
  const dir = setup()
  const env = ctxEnv(dir, { GUARDIAN_CONTEXT_MODE: 'handoff' })
  const r = runHook(GUARD, ['context'], ctxPayload(dir, 950, { stop_hook_active: true }), env)
  strictEqual(r.stdout, '')
})
test('上下文水位：无配置时默认按 1M 窗口', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-ctx-win-'))
  dirs.push(proj)
  const env = ctxEnv(dir, {
    GUARDIAN_CONTEXT_WINDOW: '',
    GUARDIAN_CONTEXT_MODE: 'handoff',
    CLAUDE_CODE_AUTO_COMPACT_WINDOW: '',
  })
  const r = runHook(
    GUARD,
    ['context'],
    ctxPayload(dir, 190000, { model: 'claude-x', cwd: proj }),
    env,
  )
  strictEqual(r.stdout, '', '默认 1M 下 19 万 token 不应触发')
  const log = readFileSync(streamPath(dir, sid('c')), 'utf8')
  ok(log.includes('"context_window_source":"default"'), '应记为默认窗口')
})
test('上下文水位：网关改写模型名时按 GUARDIAN_MODEL_WINDOWS 映射窗口', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-ctx-map-'))
  dirs.push(proj)
  const env = ctxEnv(dir, {
    GUARDIAN_CONTEXT_WINDOW: '',
    GUARDIAN_CONTEXT_MODE: 'handoff',
    GUARDIAN_MODEL_WINDOWS: 'deepseek-v4.1-flash=1m',
    ANTHROPIC_MODEL: '',
    ANTHROPIC_DEFAULT_OPUS_MODEL: '',
    ANTHROPIC_DEFAULT_SONNET_MODEL: '',
    ANTHROPIC_DEFAULT_FABLE_MODEL: '',
    ANTHROPIC_DEFAULT_HAIKU_MODEL: '',
    CLAUDE_CODE_SUBAGENT_MODEL: '',
  })
  const r = runHook(
    GUARD,
    ['context'],
    ctxPayload(dir, 190000, { model: 'deepseek-v4.1-flash', cwd: proj }),
    env,
  )
  strictEqual(r.stdout, '', '映射为 1M 时 19 万 token 不应触发')
  const log = readFileSync(streamPath(dir, sid('c')), 'utf8')
  ok(log.includes('"model":"deepseek-v4.1-flash"'), '日志应记录实际模型名')
  ok(log.includes('"context_window_source":"model-map"'), '日志应记录窗口来源')
})
test('上下文水位：内置窗口表直接识别网关别名（deepseek-v4.1-flash → 1M）', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-ctx-table-'))
  dirs.push(proj)
  const env = ctxEnv(dir, {
    GUARDIAN_CONTEXT_WINDOW: '',
    GUARDIAN_CONTEXT_MODE: 'handoff',
    GUARDIAN_MODEL_WINDOWS: '',
    ANTHROPIC_MODEL: '',
    ANTHROPIC_DEFAULT_OPUS_MODEL: '',
    ANTHROPIC_DEFAULT_SONNET_MODEL: '',
    ANTHROPIC_DEFAULT_FABLE_MODEL: '',
    ANTHROPIC_DEFAULT_HAIKU_MODEL: '',
    CLAUDE_CODE_SUBAGENT_MODEL: '',
  })
  const r = runHook(
    GUARD,
    ['context'],
    ctxPayload(dir, 190000, { model: 'deepseek-v4.1-flash', cwd: proj }),
    env,
  )
  strictEqual(r.stdout, '', '内置表按 1M 计，19 万 token 不应触发')
  const log = readFileSync(streamPath(dir, sid('c')), 'utf8')
  ok(log.includes('"context_window_source":"model-table"'), '应记为内置表命中')
})
test('上下文水位：模型名被改写时按别名环境变量的 [1M] 兜底', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-ctx-alias-'))
  dirs.push(proj)
  const env = ctxEnv(dir, {
    GUARDIAN_CONTEXT_WINDOW: '',
    GUARDIAN_CONTEXT_MODE: 'handoff',
    GUARDIAN_MODEL_WINDOWS: '',
    ANTHROPIC_MODEL: '',
    ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5[1M]',
    ANTHROPIC_DEFAULT_SONNET_MODEL: '',
    ANTHROPIC_DEFAULT_FABLE_MODEL: '',
    ANTHROPIC_DEFAULT_HAIKU_MODEL: '',
    CLAUDE_CODE_SUBAGENT_MODEL: '',
  })
  const r = runHook(
    GUARD,
    ['context'],
    ctxPayload(dir, 190000, { model: 'some-gateway-alias', cwd: proj }),
    env,
  )
  strictEqual(r.stdout, '', '别名带 [1M] 时同 token 量不应触发')
  const log = readFileSync(streamPath(dir, sid('c')), 'utf8')
  ok(log.includes('"context_window_source":"env-alias"'), '应记为别名推断')
})
test('上下文水位：分母对齐官方 auto-compact 窗口', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-ctx-acw-'))
  dirs.push(proj)
  const env = ctxEnv(dir, {
    GUARDIAN_CONTEXT_MODE: 'handoff',
    CLAUDE_CODE_AUTO_COMPACT_WINDOW: '800',
  })
  // min(1000 名义窗口, 800 压缩窗口) = 800 → 750/800 = 94%
  const r = runHook(GUARD, ['context'], ctxPayload(dir, 750, { cwd: proj }), env)
  ok(r.stdout.includes('94%'), `分母应取压缩窗口：${r.stdout}`)
})
test('上下文水位：无 usage 的 transcript 静默', () => {
  const dir = setup()
  const tx = join(dir, 'empty.jsonl')
  writeFileSync(tx, '{"type":"user","message":{"role":"user","content":"hi"}}\n')
  const r = runHook(
    GUARD,
    ['context'],
    {
      hook_event_name: 'Stop',
      session_id: sid('c'),
      cwd: process.cwd(),
      transcript_path: tx,
      stop_hook_active: false,
    },
    ctxEnv(dir, { GUARDIAN_CONTEXT_MODE: 'handoff' }),
  )
  strictEqual(r.code, 0)
  strictEqual(r.stdout, '')
})

// ── PreCompact 兜底：auto 且无 active 交接拦一代，写交接 / manual / 已拦过均放行 ─────────────
const precompactPayload = (proj, trigger, extra = {}) => ({
  hook_event_name: 'PreCompact',
  session_id: sid('p'),
  cwd: proj,
  trigger,
  ...extra,
})
const pcEnv = (dir) => ({ GUARDIAN_LOG_DIR: dir })

test('PreCompact：auto 且无 active 交接 block 一次', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-pc-'))
  dirs.push(proj)
  const r = runHook(GUARD, ['precompact'], precompactPayload(proj, 'auto'), pcEnv(dir))
  const out = JSON.parse(r.stdout)
  strictEqual(out.decision, 'block')
  ok(out.reason.includes('.claude/handoff/'), r.stdout)
  ok(out.reason.includes('handoff-template'), r.stdout)
  ok(out.reason.includes('prompt <交接文件>'), '应要求输出续做提示词')
})
test('PreCompact：写完 active 交接放行', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-pc-ok-'))
  dirs.push(proj)
  writeActiveHandoff(proj)
  const r = runHook(GUARD, ['precompact'], precompactPayload(proj, 'auto'), pcEnv(dir))
  strictEqual(r.stdout, '')
})
test('PreCompact：manual 不拦', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-pc-manual-'))
  dirs.push(proj)
  const r = runHook(GUARD, ['precompact'], precompactPayload(proj, 'manual'), pcEnv(dir))
  strictEqual(r.stdout, '')
})
test('PreCompact：同压缩窗口只拦一代，compact 后解锁', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-pc-once-'))
  dirs.push(proj)
  const first = runHook(GUARD, ['precompact'], precompactPayload(proj, 'auto'), pcEnv(dir))
  strictEqual(JSON.parse(first.stdout).decision, 'block')
  const second = runHook(GUARD, ['precompact'], precompactPayload(proj, 'auto'), pcEnv(dir))
  strictEqual(second.stdout, '', '同窗口第二次应放行')
  // 压缩真的发生后（SessionStart source=compact）解锁，下一窗口可再拦
  runHook(
    GUARD,
    ['session'],
    { hook_event_name: 'SessionStart', session_id: sid('p'), cwd: proj, source: 'compact' },
    pcEnv(dir),
  )
  const third = runHook(GUARD, ['precompact'], precompactPayload(proj, 'auto'), pcEnv(dir))
  strictEqual(JSON.parse(third.stdout).decision, 'block', '新压缩窗口应可再拦')
})

// ── SessionStart 接手：active 交接注入指路 + 留痕；clear 不注入 ─────────────────────────────
test('SessionStart：发现 active 交接注入接手指路', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-ss-resume-'))
  dirs.push(proj)
  writeActiveHandoff(proj)
  const r = runHook(
    GUARD,
    ['session'],
    { hook_event_name: 'SessionStart', session_id: sid('s'), cwd: proj, source: 'startup' },
    pcEnv(dir),
  )
  const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext
  ok(text.includes('handoff-20261123000001-t1.md'), r.stdout)
  ok(text.includes('What is ruled out'), r.stdout)
  ok(
    text.includes('User ask') && text.includes('What is true'),
    '接手指路应要求先继承原始约束与已确认结论',
  )
  ok(text.includes('改为 blocked'), '接手指路应给出方向不明就 blocked 的停手规则')
  const log = readFileSync(streamPath(dir, 'sid-s'), 'utf8')
  ok(log.includes('handoff-resume'), `应留痕 handoff-resume：${log}`)
  ok(log.includes('"handoff_from_session_id":"s1"'), log)
})
test('SessionStart：多条 active 属异常，列出并要求 activate 选定', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-ho-multi-'))
  dirs.push(proj)
  writeActiveHandoff(proj, 'handoff-20261123000001-old.md')
  writeActiveHandoff(proj, 'handoff-20261123000002-new.md')
  const r = runHook(
    GUARD,
    ['session'],
    { hook_event_name: 'SessionStart', session_id: sid('ord'), cwd: proj, source: 'startup' },
    { GUARDIAN_LOG_DIR: dir },
  )
  const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext
  ok(text.includes('2 份 active'), text)
  ok(text.includes('000001-old') && text.includes('000002-new'), text)
  ok(text.includes('activate'), text)
})

test('SessionStart：done / superseded 交接不注入', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-ho-nonactive-'))
  dirs.push(proj)
  writeActiveHandoff(proj, 'handoff-20261123000001-done.md', 'done')
  writeActiveHandoff(proj, 'handoff-20261123000002-super.md', 'superseded')
  const r = runHook(
    GUARD,
    ['session'],
    { hook_event_name: 'SessionStart', session_id: sid('n'), cwd: proj, source: 'startup' },
    { GUARDIAN_LOG_DIR: dir },
  )
  strictEqual(r.stdout, '')
})

test('SessionStart：blocked 只给一行只读提示，不注入接手指路', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-ss-blocked-'))
  dirs.push(proj)
  writeActiveHandoff(proj, 'handoff-20261123000001-b.md', 'blocked')
  const r = runHook(
    GUARD,
    ['session'],
    { hook_event_name: 'SessionStart', session_id: sid('b'), cwd: proj, source: 'startup' },
    { GUARDIAN_LOG_DIR: dir },
  )
  const text = JSON.parse(r.stdout).hookSpecificOutput.additionalContext
  ok(text.includes('1 份 blocked'), text)
  ok(!text.includes('有待续接的交接文件'), 'blocked 不应作为待续接注入')
})

test('SessionStart：source=clear 不注入交接', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-ss-clear-'))
  dirs.push(proj)
  writeActiveHandoff(proj)
  const r = runHook(
    GUARD,
    ['session'],
    { hook_event_name: 'SessionStart', session_id: sid('s2'), cwd: proj, source: 'clear' },
    pcEnv(dir),
  )
  strictEqual(r.stdout, '')
})

// ── PreToolUse：交接文件豁免 + 留痕 ─────────────────────────────────────────────────────
test('prewrite：交接目录文件豁免并留痕 handoff-write', () => {
  const dir = setup()
  const proj = mkdtempSync(join(tmpdir(), 'guardian-handoff-write-'))
  dirs.push(proj)
  const file = join(proj, '.claude', 'handoff', 'handoff-new.md')
  const r = runHook(GUARD, ['prewrite'], writePayload(proj, file), { GUARDIAN_LOG_DIR: dir })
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
  const leases = JSON.parse(readFileSync(join(dir, 'guardian-lease-state.json'), 'utf8'))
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
    GUARDIAN_LOG_DIR: dir,
    GUARDIAN_LEASE_MODE: 'deny',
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
    GUARDIAN_LOG_DIR: dir,
    GUARDIAN_LEASE_MODE: 'off',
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
    join(dir, 'guardian-lease-state.json'),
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
  let leases = JSON.parse(readFileSync(join(dir, 'guardian-lease-state.json'), 'utf8'))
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

test('子代理水位：60% 注入收敛提醒一次，回落 >10 点后重置', () => {
  const dir = setup()
  const env = ctxEnv(dir, { GUARDIAN_CONTEXT_MODE: 'handoff' })
  const files = writeSubagentTranscript(dir, 'main-a', 'abc123', 650)
  const first = runHook(
    GUARD,
    ['subguard'],
    subagentToolPayload(files, 'abc123', 'superteam:dev', 'Read'),
    env,
  )
  const out = JSON.parse(first.stdout)
  strictEqual(out.hookSpecificOutput.hookEventName, 'PreToolUse')
  ok(out.hookSpecificOutput.additionalContext.includes('开始收敛'), first.stdout)
  ok(out.hookSpecificOutput.additionalContext.includes('65%'), first.stdout)
  strictEqual(out.hookSpecificOutput.permissionDecision, undefined, '提醒不改变工具权限')

  const again = runHook(
    GUARD,
    ['subguard'],
    subagentToolPayload(files, 'abc123', 'superteam:dev', 'Read'),
    env,
  )
  strictEqual(again.stdout, '', '同档不重复提醒')

  writeSubagentTranscript(dir, 'main-a', 'abc123', 350) // 回落 30 点，重置额度
  runHook(GUARD, ['subguard'], subagentToolPayload(files, 'abc123', 'superteam:dev', 'Read'), env)
  writeSubagentTranscript(dir, 'main-a', 'abc123', 700)
  const converge = runHook(
    GUARD,
    ['subguard'],
    subagentToolPayload(files, 'abc123', 'superteam:dev', 'Read'),
    env,
  )
  ok(
    JSON.parse(converge.stdout).hookSpecificOutput.additionalContext.includes('收尾线'),
    converge.stdout,
  )

  const log = readFileSync(streamPath(dir, sid('sub')), 'utf8')
  ok(log.includes('"hook":"subagent-context"'), log)
  ok(log.includes('"action":"warn"'), log)
  ok(log.includes('"action":"converge"'), log)
})

test('子代理水位：85% 拒绝扩展类工具、放行 Write 类', () => {
  const dir = setup()
  const env = ctxEnv(dir, { GUARDIAN_CONTEXT_MODE: 'handoff' })
  const files = writeSubagentTranscript(dir, 'main-b', 'def456', 900)

  const write = runHook(
    GUARD,
    ['subguard'],
    subagentToolPayload(files, 'def456', 'superteam:dev', 'Write'),
    env,
  )
  const writeOut = JSON.parse(write.stdout)
  strictEqual(writeOut.hookSpecificOutput.permissionDecision, undefined, 'Write 放行')
  ok(writeOut.hookSpecificOutput.additionalContext.includes('90%'), write.stdout)

  const read = runHook(
    GUARD,
    ['subguard'],
    subagentToolPayload(files, 'def456', 'superteam:dev', 'Read'),
    env,
  )
  const readOut = JSON.parse(read.stdout)
  strictEqual(readOut.hookSpecificOutput.permissionDecision, 'deny')
  ok(readOut.hookSpecificOutput.permissionDecisionReason.includes('停止扩展调研'), read.stdout)
  const log = readFileSync(streamPath(dir, sid('sub')), 'utf8')
  ok(log.includes('"action":"deny"'), log)
})

test('子代理水位：发生过自动压缩按临界档处理', () => {
  const dir = setup()
  const env = ctxEnv(dir, { GUARDIAN_CONTEXT_MODE: 'handoff' })
  const files = writeSubagentTranscript(dir, 'main-c', 'ghi789', 200, { compactPreTokens: 800 })
  const r = runHook(
    GUARD,
    ['subguard'],
    subagentToolPayload(files, 'ghi789', 'superteam:dev', 'Grep'),
    env,
  )
  const out = JSON.parse(r.stdout)
  strictEqual(out.hookSpecificOutput.permissionDecision, 'deny')
  ok(out.hookSpecificOutput.permissionDecisionReason.includes('自动压缩'), r.stdout)
})

test('子代理水位：SubagentStop 70% 以上拦一次，stop_hook_active 放行', () => {
  const dir = setup()
  const env = ctxEnv(dir, { GUARDIAN_CONTEXT_MODE: 'handoff' })
  const files = writeSubagentTranscript(dir, 'main-d', 'jkl012', 750)
  const blocked = runHook(
    GUARD,
    ['subagent'],
    subagentStopPayload(files, 'jkl012', 'superteam:dev'),
    env,
  )
  const out = JSON.parse(blocked.stdout)
  strictEqual(out.decision, 'block')
  ok(out.reason.includes('证据路径') && out.reason.includes('未完成项'), blocked.stdout)
  ok(out.reason.includes('75%'), blocked.stdout)

  const allowed = runHook(
    GUARD,
    ['subagent'],
    subagentStopPayload(files, 'jkl012', 'superteam:dev', { stop_hook_active: true }),
    env,
  )
  strictEqual(allowed.stdout, '')

  const log = readFileSync(streamPath(dir, sid('sub')), 'utf8')
  ok(log.includes('"action":"stop-block"'), log)
  ok(log.includes('"action":"stop-allow"'), log)
})

test('子代理水位：SubagentStop 低水位 / 内部 agent / warn 模式放行', () => {
  const dir = setup()
  const env = ctxEnv(dir, { GUARDIAN_CONTEXT_MODE: 'handoff' })
  const low = writeSubagentTranscript(dir, 'main-e', 'low123', 400)
  const rLow = runHook(GUARD, ['subagent'], subagentStopPayload(low, 'low123', 'Explore'), env)
  strictEqual(rLow.stdout, '')

  const high = writeSubagentTranscript(dir, 'main-f', 'inner1', 900)
  const rInner = runHook(GUARD, ['subagent'], subagentStopPayload(high, 'inner1', ''), env)
  strictEqual(rInner.stdout, '', 'agent_type 为空的内部 agent 跳过')

  const rWarn = runHook(
    GUARD,
    ['subagent'],
    subagentStopPayload(high, 'inner1', 'superteam:dev'),
    ctxEnv(dir, { GUARDIAN_CONTEXT_MODE: 'warn' }),
  )
  strictEqual(rWarn.stdout, '', 'warn 模式只记录不拦')
})

test('子代理水位：SubagentStop 检测到自动压缩也拦', () => {
  const dir = setup()
  const env = ctxEnv(dir, { GUARDIAN_CONTEXT_MODE: 'handoff' })
  const files = writeSubagentTranscript(dir, 'main-g', 'cmp123', 200, { compactPreTokens: 800 })
  const r = runHook(GUARD, ['subagent'], subagentStopPayload(files, 'cmp123', 'superteam:dev'), env)
  const out = JSON.parse(r.stdout)
  strictEqual(out.decision, 'block')
  ok(out.reason.includes('自动压缩'), r.stdout)
})

test('子代理水位：启动器 subguard 主会话载荷快退（无 agent_id 不启 Node）', () => {
  const sh = new URL('../scripts/guardian.sh', import.meta.url).pathname
  const r = spawnSync('bash', [sh, 'subguard'], {
    input: JSON.stringify({
      hook_event_name: 'PreToolUse',
      session_id: 'x',
      tool_name: 'Read',
      tool_input: {},
    }),
    encoding: 'utf8',
    timeout: 10000,
  })
  strictEqual(r.status, 0)
  strictEqual(r.stdout, '')
})
