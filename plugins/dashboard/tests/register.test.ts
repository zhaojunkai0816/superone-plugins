import { describe, expect, test } from 'claude-code/testing'
import { DEFAULT_PORT, commandSpec, openDashboard, portCandidates } from '../hooks/register'
import type { DashboardEngine } from '../hooks/register'

const START = { surface: 'terminal' as const, isInteractive: true, cwd: '/work/app' }

/**
 * 构造最小引擎桩（只覆盖 openDashboard 用到的两个方法）。
 *
 * @param run process.run 的行为
 * @param spawn process.spawn 的行为
 * @returns Engine 桩
 */
function engineStub(
  run: (argv: readonly string[]) => Promise<{ exitCode: number; stdout: string; stderr: string }>,
  spawn: (argv: readonly string[]) => AsyncIterable<unknown> = () => {
    throw new Error('spawn unavailable')
  },
): DashboardEngine {
  return {
    process: { run, spawn: (request: { argv: readonly string[] }) => spawn(request.argv) },
    clock: { sleep: async () => {} },
  } as unknown as DashboardEngine
}

describe('端口候选', () => {
  test('从默认端口起连续 10 个候选', () => {
    const ports = portCandidates()
    expect(ports[0]).toBe(DEFAULT_PORT)
    expect(ports).toHaveLength(10)
    expect(ports[9]).toBe(DEFAULT_PORT + 9)
  })
})

describe('/dashboard 命令', () => {
  test('session.start 注册 dashboard 命令', async ($, on) => {
    const names: string[] = []
    on('command.register', (_$, e) => {
      names.push(e.name)
      return { value: { command: e.name } }
    })
    on('session.start', (_$, e) => ({ cwd: e.cwd }))
    await $.session.start(START)
    expect(names).toContain('dashboard')
    expect(commandSpec().name).toBe('dashboard')
  })

  test('驾驶舱已在运行时直接打开并回报地址', async () => {
    const $ = engineStub(async () => ({ exitCode: 0, stdout: '', stderr: '' }))
    await expect(openDashboard($, 'nexusops-dashboard')).resolves.toContain(
      `http://127.0.0.1:${DEFAULT_PORT}`,
    )
  })

  test('命令缺失时给出安装指引', async () => {
    const $ = engineStub(async () => {
      throw new Error('ENOENT')
    })
    await expect(openDashboard($, 'nexusops-dashboard')).resolves.toContain('npm link')
  })

  test('未运行且启动失败时给出排查方向', async () => {
    const $ = engineStub(async () => ({ exitCode: 3, stdout: '', stderr: '' }))
    await expect(openDashboard($, 'nexusops-dashboard')).resolves.toContain('启动失败')
  })

  test('启动成功后轮询到运行状态即回报地址', async () => {
    let statusCalls = 0
    const $ = engineStub(
      async (argv) => {
        if (argv[1] === 'status') {
          statusCalls += 1
          return { exitCode: statusCalls === 1 ? 3 : 0, stdout: '', stderr: '' }
        }
        return { exitCode: 0, stdout: '', stderr: '' }
      },
      async function* () {
        return { code: 0, signal: null }
      },
    )
    await expect(openDashboard($, 'nexusops-dashboard')).resolves.toContain(
      `http://127.0.0.1:${DEFAULT_PORT}`,
    )
    expect(statusCalls).toBe(2)
  })

  test('默认端口被占用时自动顺延到下一个候选端口', async () => {
    const spawned: string[] = []
    const statusCounts = new Map<string, number>()
    const $ = engineStub(
      async (argv) => {
        if (argv[1] !== 'status') return { exitCode: 0, stdout: '', stderr: '' }
        const port = argv[3] as string
        const count = (statusCounts.get(port) ?? 0) + 1
        statusCounts.set(port, count)
        // 默认端口始终不可用；下一个端口启动后就绪
        const ready = port === String(DEFAULT_PORT + 1) && count >= 2
        return { exitCode: ready ? 0 : 3, stdout: '', stderr: '' }
      },
      async function* (argv) {
        spawned.push(argv.join(' '))
        if (argv.includes(String(DEFAULT_PORT))) {
          yield { stream: 'stderr', text: `端口 ${DEFAULT_PORT} 已被占用，换个端口重试` }
          return { code: 1, signal: null }
        }
        return { code: 0, signal: null }
      },
    )
    await expect(openDashboard($, 'nexusops-dashboard')).resolves.toContain(
      `http://127.0.0.1:${DEFAULT_PORT + 1}`,
    )
    expect(spawned).toHaveLength(2)
  })
})