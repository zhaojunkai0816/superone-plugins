// obs-capture.test.mjs —— 观测采集脚本：hook/mod 事件 → superone-daemon RPC 映射与失败行为。
import { test, after } from 'node:test'
import { deepStrictEqual, strictEqual, ok } from 'node:assert'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'

const SCRIPT = new URL('../scripts/obs-capture.mjs', import.meta.url).pathname
const roots = []
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

/** 建短路径临时目录（Unix socket 路径有 104 字节上限）。 */
function mkShortDir() {
  const base = existsSync('/tmp') ? '/tmp' : tmpdir()
  const root = mkdtempSync(join(base, 'obs-capture-'))
  roots.push(root)
  return root
}

/**
 * 起假 daemon：把收到的请求追加进 requests，逐条回 ok。
 * @param socketPath socket 路径。
 * @returns {Promise<{server: import('node:net').Server, requests: object[]}>} 服务与请求列表。
 */
function startFakeDaemon(socketPath) {
  const requests = []
  const server = createServer((socket) => {
    socket.setEncoding('utf8')
    let buffer = ''
    socket.on('data', (chunk) => {
      buffer += chunk
      let newline = buffer.indexOf('\n')
      while (newline >= 0) {
        const line = buffer.slice(0, newline)
        buffer = buffer.slice(newline + 1)
        const request = JSON.parse(line)
        requests.push(request)
        socket.write(`${JSON.stringify({ protocol: 1, ok: true, result: { id: 1 } })}\n`)
        newline = buffer.indexOf('\n')
      }
    })
  })
  return new Promise((resolve) => {
    server.listen(socketPath, () => resolve({ server, requests }))
  })
}

/**
 * 以给定参数/载荷与环境变量跑采集脚本。
 * @param args 命令行参数。
 * @param stdin 标准输入文本（null 表示不写 stdin）。
 * @param env 额外环境变量。
 * @returns {Promise<{code: number, stderr: string}>} 退出码与 stderr。
 */
function run(args, stdin, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], {
      env: { ...process.env, AINMM_OBS_ENABLED: '', AINMM_OBS_FULL: '', ...env },
      stdio: ['pipe', 'ignore', 'pipe'],
    })
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    if (stdin !== null) child.stdin.end(stdin)
    else child.stdin.end()
    child.on('exit', (code) => resolve({ code: code ?? 1, stderr }))
  })
}

test('SessionStart 写 session.start + event(session-start)', async () => {
  const dir = mkShortDir()
  const socketPath = join(dir, 'daemon.sock')
  const { server, requests } = await startFakeDaemon(socketPath)
  try {
    const { code } = await run(
      [],
      JSON.stringify({
        hook_event_name: 'SessionStart',
        session_id: 's-1',
        cwd: '/repo/demo',
        source: 'startup',
      }),
      { SUPERONE_SOCKET: socketPath },
    )
    strictEqual(code, 0)
    deepStrictEqual(requests[0], {
      protocol: 1,
      id: requests[0].id,
      method: 'session.start',
      params: { cwd: '/repo/demo', session_id: 's-1', hook_event_name: 'SessionStart' },
    })
    strictEqual(requests[1].method, 'event.record')
    strictEqual(requests[1].params.event, 'session-start')
    strictEqual(requests[1].params.source, 'observability')
  } finally {
    server.close()
  }
})

test('SessionEnd 写 session.end + event(session-end)', async () => {
  const dir = mkShortDir()
  const socketPath = join(dir, 'daemon.sock')
  const { server, requests } = await startFakeDaemon(socketPath)
  try {
    const { code } = await run(
      [],
      JSON.stringify({ hook_event_name: 'SessionEnd', session_id: 's-1', reason: 'exit' }),
      { SUPERONE_SOCKET: socketPath },
    )
    strictEqual(code, 0)
    strictEqual(requests[0].method, 'session.end')
    deepStrictEqual(requests[0].params, { session_id: 's-1' })
    strictEqual(requests[1].params.event, 'session-end')
    ok(requests[1].params.payload.includes('exit'))
  } finally {
    server.close()
  }
})

test('UserPromptSubmit 写 event(prompt) + detail(prompt)，关明细时只写 event', async () => {
  const dir = mkShortDir()
  const socketPath = join(dir, 'daemon.sock')
  const { server, requests } = await startFakeDaemon(socketPath)
  try {
    const payload = JSON.stringify({
      hook_event_name: 'UserPromptSubmit',
      session_id: 's-1',
      prompt: '帮我看下  这段代码',
    })
    strictEqual((await run([], payload, { SUPERONE_SOCKET: socketPath })).code, 0)
    strictEqual(requests[0].method, 'event.record')
    strictEqual(requests[0].params.event, 'prompt')
    strictEqual(requests[0].params.payload.includes('"length":10'), true)
    strictEqual(requests[1].method, 'detail.record')
    strictEqual(requests[1].params.kind, 'prompt')
    ok(requests[1].params.payload.includes('帮我看下  这段代码'))

    const before = requests.length
    strictEqual(
      (
        await run([], payload, {
          SUPERONE_SOCKET: socketPath,
          CLAUDE_PLUGIN_OPTION_AINMM_OBS_FULL: 'false',
        })
      ).code,
      0,
    )
    strictEqual(requests.length, before + 1)
    strictEqual(requests[before].method, 'event.record')
  } finally {
    server.close()
  }
})

test('PreToolUse 的 Skill/Agent 与 PostToolUse 的工具事件归一化', async () => {
  const dir = mkShortDir()
  const socketPath = join(dir, 'daemon.sock')
  const { server, requests } = await startFakeDaemon(socketPath)
  try {
    const cases = [
      {
        payload: {
          hook_event_name: 'PreToolUse',
          session_id: 's-1',
          cwd: '/repo/demo',
          tool_name: 'Skill',
          tool_input: { skill: 'go:go-coding-style' },
        },
        event: 'skill',
        summary: 'go:go-coding-style',
      },
      {
        payload: {
          hook_event_name: 'PreToolUse',
          session_id: 's-1',
          cwd: '/repo/demo',
          tool_name: 'Task',
          tool_input: { subagent_type: 'Explore' },
        },
        event: 'agent',
        summary: 'Explore',
      },
      {
        payload: {
          hook_event_name: 'PostToolUse',
          session_id: 's-1',
          cwd: '/repo/demo',
          tool_name: 'Bash',
          tool_input: { command: 'npm test' },
          tool_response: { is_error: false },
        },
        event: 'bash-post',
        summary: 'npm test',
      },
      {
        payload: {
          hook_event_name: 'PostToolUse',
          session_id: 's-1',
          cwd: '/repo/demo',
          tool_name: 'Read',
          tool_input: { file_path: '/x/plugins/go/skills/go-testing/SKILL.md' },
        },
        event: 'skill-read',
        summary: 'go-testing',
      },
    ]
    for (const item of cases) {
      const before = requests.length
      strictEqual(
        (await run([], JSON.stringify(item.payload), { SUPERONE_SOCKET: socketPath })).code,
        0,
      )
      const event = requests[before]
      strictEqual(event.method, 'event.record')
      strictEqual(event.params.event, item.event)
      strictEqual(event.params.summary, item.summary)
    }
    const bashDetail = requests.find(
      (item) => item.method === 'detail.record' && item.params.payload.includes('npm test'),
    )
    ok(bashDetail !== undefined)
  } finally {
    server.close()
  }
})

test('Stop / PreCompact / 未知事件', async () => {
  const dir = mkShortDir()
  const socketPath = join(dir, 'daemon.sock')
  const { server, requests } = await startFakeDaemon(socketPath)
  try {
    strictEqual(
      (
        await run(
          [],
          JSON.stringify({ hook_event_name: 'Stop', session_id: 's-1', cwd: '/repo' }),
          {
            SUPERONE_SOCKET: socketPath,
          },
        )
      ).code,
      0,
    )
    strictEqual(requests[0].params.event, 'stop')
    strictEqual(
      (
        await run(
          [],
          JSON.stringify({ hook_event_name: 'PreCompact', session_id: 's-1', trigger: 'auto' }),
          { SUPERONE_SOCKET: socketPath },
        )
      ).code,
      0,
    )
    strictEqual(requests[1].params.event, 'compact')
    strictEqual(requests[1].params.summary, 'auto')

    const before = requests.length
    strictEqual(
      (
        await run([], JSON.stringify({ hook_event_name: 'UnknownEvent' }), {
          SUPERONE_SOCKET: socketPath,
        })
      ).code,
      0,
    )
    strictEqual(requests.length, before)
  } finally {
    server.close()
  }
})

test('mod --append：turn / task / skill-prompt / agent 事件映射', async () => {
  const dir = mkShortDir()
  const socketPath = join(dir, 'daemon.sock')
  const { server, requests } = await startFakeDaemon(socketPath)
  try {
    const env = { SUPERONE_SOCKET: socketPath }
    strictEqual(
      (
        await run(
          [
            '--append',
            'turn',
            's-1',
            '/repo',
            'dur=900',
            'in=10',
            'out=20',
            'cache_r=3',
            'cache_w=4',
            'model=m',
            'agent=main',
            'ctx=500',
            'task=t1',
          ],
          null,
          env,
        )
      ).code,
      0,
    )
    deepStrictEqual(requests[0].method, 'turn.record')
    const turn = requests[0].params
    strictEqual(turn.session_id, 's-1')
    strictEqual(turn.dur_ms, 900)
    strictEqual(turn.tokens_in, 10)
    strictEqual(turn.tokens_out, 20)
    strictEqual(turn.cache_read, 3)
    strictEqual(turn.cache_write, 4)
    strictEqual(turn.ctx, 500)
    strictEqual(turn.model, 'm')
    strictEqual(turn.agent, 'main')
    strictEqual(turn.task_id, 't1')

    strictEqual(
      (
        await run(
          [
            '--append',
            'task-start',
            's-1',
            '/repo',
            'task=t1',
            'desc=实现登录',
            'src=delivery',
            'sid_full=s-1-full',
          ],
          null,
          env,
        )
      ).code,
      0,
    )
    strictEqual(requests[1].method, 'task.start')
    strictEqual(requests[1].params.task_id, 't1')
    strictEqual(requests[1].params.session_id, 's-1-full')
    strictEqual(requests[1].params.desc, '实现登录')

    strictEqual(
      (await run(['--append', 'task-end', 's-1', '/repo', 'task=t1', 'src=delivery'], null, env))
        .code,
      0,
    )
    strictEqual(requests[2].method, 'task.end')
    strictEqual(requests[2].params.task_id, 't1')

    strictEqual(
      (
        await run(
          [
            '--append',
            'skill-prompt',
            's-1',
            '/repo',
            'go:go-coding-style',
            'src=plugin',
            'plugin=go',
          ],
          null,
          env,
        )
      ).code,
      0,
    )
    strictEqual(requests[3].params.event, 'skill-prompt')
    strictEqual(requests[3].params.payload.includes('go:go-coding-style'), true)
  } finally {
    server.close()
  }
})

test('daemon 不可用时写 stderr 且非零退出（不静默降级）', async () => {
  const dir = mkShortDir()
  const { code, stderr } = await run(
    [],
    JSON.stringify({ hook_event_name: 'SessionStart', session_id: 's-1', cwd: '/repo' }),
    { SUPERONE_SOCKET: join(dir, 'missing.sock') },
  )
  strictEqual(code, 1)
  ok(stderr.includes('写 daemon 失败'))
})

test('总开关关闭时不发任何请求', async () => {
  const dir = mkShortDir()
  const socketPath = join(dir, 'daemon.sock')
  const { server, requests } = await startFakeDaemon(socketPath)
  try {
    const { code } = await run(
      [],
      JSON.stringify({ hook_event_name: 'SessionStart', session_id: 's-1', cwd: '/repo' }),
      { SUPERONE_SOCKET: socketPath, AINMM_OBS_ENABLED: 'false' },
    )
    strictEqual(code, 0)
    strictEqual(requests.length, 0)
  } finally {
    server.close()
  }
})
