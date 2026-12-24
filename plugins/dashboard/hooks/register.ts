import type { On } from 'claude-code'

/** 命令返回结构（与 `$.process.run` 的结果同形）。 */
export interface ProcessResult {
  exitCode: number
  stdout: string
  stderr: string
}

/** 子进程流（`$.process.spawn` 的返回面）。 */
export interface SpawnStream {
  [Symbol.asyncIterator](): AsyncIterator<unknown>
}

/** openDashboard 只依赖引擎的进程与时钟两个面。 */
export interface DashboardEngine {
  process: {
    run: (argv: readonly string[], init?: { timeoutMs?: number }) => Promise<ProcessResult>
    spawn: (request: { argv: readonly string[] }) => SpawnStream
  }
  clock: {
    sleep: (ms: number) => Promise<void>
  }
}

/**
 * `/dashboard` 入口：启动（或复用）NexusOps 项目驾驶舱服务，并用系统浏览器打开。
 *
 * - 服务由 mod 会话托管：`$.process.spawn` 的子进程随模块卸载结束，不留守后台。
 * - 默认端口被占用时自动顺延到相邻候选端口，不需要用户配置。
 * - 已在候选端口运行的服务直接复用（多会话 / 重复执行不打架）。
 * - 浏览器拉起交给 `nexusops-dashboard open`（CLI 侧按平台处理 open / start / xdg-open）。
 * - 失败不阻塞会话：命令返回一句人话结论与下一步。
 */

/** 默认驾驶舱命令（固定走 PATH）。 */
const DEFAULT_BIN = 'nexusops-dashboard'

/** 默认监听端口：IANA 未分配段，避开 Linux 临时端口（32768+）与 macOS 临时端口（49152+）。 */
export const DEFAULT_PORT = 27319

/** 端口候选数：从默认端口起连续探测，冲突自动顺延。 */
const PORT_CANDIDATE_COUNT = 10

/** 启动后轮询就绪的间隔与次数。 */
const READY_POLL_MS = 250
const READY_POLL_COUNT = 24

/** 单次命令超时（status/open 只做本机探测，留足冷启动余量）。 */
const PROCESS_TIMEOUT_MS = 3_000

/**
 * 按顺序探测的端口候选：默认端口起连续 N 个。
 *
 * @returns 候选端口列表
 */
export function portCandidates(): number[] {
  return Array.from({ length: PORT_CANDIDATE_COUNT }, (_, index) => DEFAULT_PORT + index)
}

/**
 * 注册 `/dashboard` 命令（与引擎自带命令同名时静默让位）。
 *
 * @returns 命令规格
 */
export function commandSpec(): { name: string; description: string } {
  return {
    name: 'dashboard',
    description: '启动并打开 NexusOps 项目驾驶舱（总览 / 会话 / 覆盖率 / Hooks 门禁 / 观测台账）',
  }
}

/**
 * 跑一次驾驶舱子命令；无法启动返回 null（调用方给安装指引）。
 *
 * @param $ 引擎接口
 * @param bin 可执行文件
 * @param args 参数
 * @returns 进程结果或 null
 */
async function runDashboard(
  $: DashboardEngine,
  bin: string,
  args: readonly string[],
): Promise<ProcessResult | null> {
  try {
    return await $.process.run([bin, ...args], { timeoutMs: PROCESS_TIMEOUT_MS })
  } catch {
    return null
  }
}

/**
 * 后台消费子进程输出（保持子进程存活；会话结束随模块卸载终止）。
 * 收集 stderr 与退出码，供启动失败时回报一句可排查的原因。
 *
 * @param stream `$.process.spawn` 返回的流
 * @returns `{ stderr, state }`：stderr 累积器与进程终态
 */
function drain(stream: AsyncIterable<unknown>): {
  stderr: () => string
  state: () => { finished: boolean; exitCode: number | null }
} {
  let stderr = ''
  let finished = false
  let exitCode: number | null = null
  void (async () => {
    try {
      const iterator = stream[Symbol.asyncIterator]()
      for (;;) {
        const step = await iterator.next()
        if (step.done === true) {
          const result = step.value as { code?: unknown } | undefined
          exitCode = typeof result?.code === 'number' ? result.code : 0
          break
        }
        const chunk = step.value as { stream?: unknown; text?: unknown } | undefined
        if (chunk?.stream === 'stderr' && typeof chunk.text === 'string') {
          stderr += chunk.text
        }
      }
    } catch {
      exitCode = exitCode ?? 1
    } finally {
      finished = true
    }
  })()
  return {
    stderr: () => stderr,
    state: () => ({ finished, exitCode }),
  }
}

/** 单端口启动结果：占用则换下一个候选，否则带一句面向用户的结论。 */
type StartOutcome = { kind: 'busy' } | { kind: 'done'; text: string }

/**
 * 在指定端口启动服务并轮询就绪。
 *
 * @param $ 引擎接口
 * @param bin 可执行文件
 * @param port 监听端口
 * @returns 端口被占用返回 `busy`，否则返回面向用户的结论
 */
async function startOn(
  $: DashboardEngine,
  bin: string,
  port: number,
): Promise<StartOutcome> {
  const url = `http://127.0.0.1:${port}`
  let child: ReturnType<typeof drain>
  try {
    const stream = $.process.spawn({
      argv: [bin, 'serve', '--open', '--port', String(port)],
    })
    child = drain(stream)
  } catch {
    return {
      kind: 'done',
      text: `驾驶舱启动失败：${bin} serve 无法运行。先手动执行 ${bin} serve 查看原因。`,
    }
  }

  for (let i = 0; i < READY_POLL_COUNT; i += 1) {
    await $.clock.sleep(READY_POLL_MS)
    const status = await runDashboard($, bin, ['status', '--port', String(port)])
    if (status !== null && status.exitCode === 0) {
      return { kind: 'done', text: `驾驶舱已打开：${url}` }
    }
    const state = child.state()
    if (state.finished && state.exitCode !== null && state.exitCode !== 0) {
      const detail = child.stderr().trim()
      if (detail.includes('已被占用')) return { kind: 'busy' }
      return {
        kind: 'done',
        text:
          detail !== ''
            ? detail
            : `驾驶舱启动失败（退出码 ${state.exitCode}）：先手动执行 ${bin} serve 查看原因。`,
      }
    }
  }

  return { kind: 'done', text: `驾驶舱正在启动：${url}（首次加载可能稍慢，稍后刷新页面）。` }
}

/**
 * 打开驾驶舱：沿候选端口探测，已运行则复用并打开，未运行则在空闲端口启动后打开。
 *
 * @param $ 引擎接口
 * @param bin 可执行文件
 * @returns 面向用户的一句话结论
 */
export async function openDashboard($: DashboardEngine, bin: string): Promise<string> {
  for (const port of portCandidates()) {
    const url = `http://127.0.0.1:${port}`
    const status = await runDashboard($, bin, ['status', '--port', String(port)])

    if (status === null) {
      return `没找到驾驶舱命令「${bin}」：先在 CLI 仓执行 npm link，或全局安装 @nexusops/dashboard，再试 /dashboard。`
    }
    if (status.exitCode === 0) {
      const opened = await runDashboard($, bin, ['open', '--port', String(port)])
      if (opened !== null && opened.exitCode === 0) return `驾驶舱已打开：${url}`
      const detail = opened?.stderr.trim() ?? ''
      return detail !== '' ? detail : `浏览器拉起失败，请手动打开 ${url}`
    }
    if (status.exitCode !== 3) {
      const detail = status.stderr.trim()
      return detail !== '' ? detail : `驾驶舱状态探测失败（退出码 ${status.exitCode}）。`
    }

    const started = await startOn($, bin, port)
    if (started.kind === 'busy') continue
    return started.text
  }

  const ports = portCandidates()
  const first = ports[0]
  const last = ports[ports.length - 1]
  return `驾驶舱端口 ${first}-${last} 都被占用：先关闭占用这些端口的程序，再试 /dashboard。`
}

/**
 * mod 注册入口。
 *
 * @param on 事件注册
 */
export function register(on: On): void {
  on('session.start', ($, e, next) => {
    const spec = commandSpec()
    return $.command
      .register(spec)
      .then(() => next(e))
      .catch(() => next(e))
  })

  on('command.run', { command: 'dashboard' }, async ($) => {
    try {
      return { text: await openDashboard($ as unknown as DashboardEngine, DEFAULT_BIN) }
    } catch {
      return { text: '驾驶舱启动失败：请先手动执行 nexusops-dashboard serve 查看原因。' }
    }
  })
}