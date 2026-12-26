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

const pcEnv = (dir) => ({ GUARDIAN_LOG_DIR: dir })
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

