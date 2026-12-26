import type { EngineInterface, On, PluginOptions } from 'claude-code'

// —— 观测采集升级（observability 的 mod 组件，与 settings hook 快照并存）——
//
// settings hook（nexusops-observability capture stdin 模式）只能看到工具调用快照，三类信号它拿不到，
// mod 在进程内补采（纯 observe：next(e) 直通 + .catch fail-open，全程静默）：
//   1. skill.prompt —— skill 真实展开（Skill 工具调用、自动加载、命令展开都经过这里），
//      附来源与插件名（src=/plugin= 字段需 Claude Code v2.1.299+，旧版运行时读不到记 -）。
//   2. agent.spawn —— 子代理真实启动（next 解析即已启动，deny 不记），附解析后模型；
//      agent.offer —— 某类型被提供给模型（死 agent 的分母信号；会话内同类型去重防刷新噪音）。
//   3. turn.complete —— 每 turn 的 token 用量（in/out/cache 读/写 + 模型 + 时长），
//      子代理 turn 带 agentId，用 agent-spawn 建的 agentId→类型映射归到 subagent 类型。
//      取 turn.complete 而非 turn.step：e.usage 已是逐响应求和 + 最后模型 + agentId，
//      同字段一行/turn，且不占流式热路径。无 usage 的 turn（零响应即中断/报错）不落行。
//      求和口径是「成本」视角；「瞬时水位」另采（1.17.0）——turn.complete 的 usage 对多请求
//      turn 是 N 倍放大（每请求的 cache 都计入），除以窗口算不出瞬时上下文（2026-10-29 台账
//      实测验尸：峰值 turn 30M、全会话 input 才 1.9M）。故加 turn.step 观察者：每请求结束后
//      只在内存记「末次响应 ctx = in+cache_r+cache_w」（上下文单调增长，末次请求即峰值；
//      Anthropic 语义三者和 ≈ 该请求完整 prompt，各模型/路由经协议翻译后同形状），零 I/O 不占
//      热路径；turn.complete 落行时消费为 ctx= 字段，报告侧对窗口已知模型判 45%~55% 警戒线。
//   4. 项目任务台账（1.11.0 V0）——注册主从两通道：
//      显式（主）：tool.call(Bash) 命令含 `ainmm-task-register start|end ...` marker 即解析
//      （交付链命令 echo 触发，转录可见可审计；解析失败静默忽略——脏 marker 不产生脏账），
//      代发 task-start（task/desc/src=delivery/sid_full）与 task-end（task/src=delivery）；
//      兜底（辅）：agent.spawn 时本会话无活跃任务 → 建 auto-<sid8> 任务（src=auto）。
//      一会话同时只一个活跃任务（V1 不做栈），新 start 覆盖旧活跃为隐式取代（报告侧推导
//      superseded）；turn.complete 载荷在有活跃任务时追加 task=<id>——token 三维归账的 join 键。
//      mod 实例即会话级，活跃任务放模块级状态即可；会话结束不感知（V1 如实不做，
//      无 end 超时任务由报告侧标 auto-closed）。
//
// 唯一落点是 superone-daemon 的本地库：$.fs.write 是整文件替换（非 append 且有 4MiB 上限）——一律
// $.process.run 起 obs-capture.mjs --append 经 socket 写 daemon（event / turn / task，失败不静默降级）。
// 双记去重放报告侧：同会话有 skill-prompt/agent-spawn 时 nexusops-observability report 只认 mod 行
// （「mod 事件优先、快照兜底」，见报告 §6 口径备忘）。

/** 单条台账 append 的进程超时（ms）：CLI 只做一次写，给足冷启动余量 */
export const APPEND_TIMEOUT_MS = 10_000

// —— Node 解释器探测（mod 无 process 全局，经 PATH 解析；进程级缓存）——

/** 候选 node → node.exe：macOS/Linux 首个即中；Windows 上 node 解析失败自然落到 node.exe。 */
const NODE_CANDIDATES: readonly string[] = ['node', 'node.exe']

let nodeProbe: Promise<string | null> | undefined

/** 探测 PATH 上可用的 Node（进程级缓存含 in-flight；全缺返回 null，调用方静默跳过——失败静默红线）。
 *  settings hook 侧的 obs-hook.sh 直接 exec CLI，两处写入口语义一致。 */
export function resolveNode($: EngineInterface): Promise<string | null> {
  nodeProbe ??= (async () => {
    for (const cand of NODE_CANDIDATES) {
      const ok = await $.process
        .run([cand, '--version'], { timeoutMs: 3_000 })
        .then((r: { exitCode: number }) => r.exitCode === 0)
        .catch(() => false)
      if (ok) return cand
    }
    return null
  })()
  return nodeProbe
}

/** agentId→类型映射条数上限（长会话/多子代理防无限增长，超出丢最旧） */
const AGENT_MAP_CAP = 512

/** 末次响应 ctx 表上限（按 agentId 键；超出丢最旧） */
const CTX_CAP = 512

/** agent-offer 会话内去重表上限（sid → 已记类型集合；超出丢最旧会话） */
const OFFER_CAP = 128

/** userConfig 的 AINMM_OBS_ENABLED（/config 面板）总开关；缺省 = 默认开 */
export function isEnabled(options: PluginOptions | undefined): boolean {
  return (options?.AINMM_OBS_ENABLED ?? true) !== false
}

/** skill 名归一：裸名 + 有插件名 → `插件:skill`（对齐 Skill 工具/台账的命名空间口径） */
export function skillNameOf(skill: string, pluginName?: string): string {
  return pluginName !== undefined && pluginName !== '' && !skill.includes(':')
    ? `${pluginName}:${skill}`
    : skill
}

/** skill.prompt 的来源字段（v2.1.299+ 才有；旧版类型/运行时没有 → undefined，落台账记 -） */
export function skillSourceOf(e: { skill: string }): { source?: string; pluginName?: string } {
  const x = e as unknown as { source?: unknown; pluginName?: unknown }
  return {
    source: typeof x.source === 'string' ? x.source : undefined,
    pluginName: typeof x.pluginName === 'string' ? x.pluginName : undefined,
  }
}

/** turn.complete 的 usage 形状（四项 token 计数 + 最后应答的模型） */
export type TurnUsageLike = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
  model: string
}

/** turn.complete → 台账 turn 行载荷（纯函数）；ctx 有值时附水位字段（1.17.0） */
export function turnPartsOf(
  durationMs: number,
  usage: TurnUsageLike,
  agent: string,
  ctx?: number,
): string[] {
  const parts = [
    `dur=${Math.max(0, Math.round(durationMs))}`,
    `in=${usage.input_tokens}`,
    `out=${usage.output_tokens}`,
    `cache_r=${usage.cache_read_input_tokens}`,
    `cache_w=${usage.cache_creation_input_tokens}`,
    `model=${usage.model}`,
    `agent=${agent}`,
  ]
  if (ctx !== undefined) parts.push(`ctx=${ctx}`)
  return parts
}

/**
 * 末次响应的瞬时上下文（水位采集，1.17.0）：in + cache_r + cache_w。
 * Anthropic usage 语义下三者之和 ≈ 该请求的完整 prompt（未命中 + 缓存命中 + 新写缓存）；
 * 上下文在 turn 内单调增长，末次请求的 ctx 即本 turn 峰值水位。
 * usage 是协议翻译后的 Anthropic 形状，各模型/路由同口径——字段缺失按 0（防御）。
 */
export function ctxOfUsage(usage: {
  input_tokens?: number
  cache_read_input_tokens?: number
  cache_creation_input_tokens?: number
}): number {
  return (
    (usage.input_tokens ?? 0) +
    (usage.cache_read_input_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0)
  )
}

/** 记某 agent 的末次响应 ctx（容量超限丢最旧） */
export function rememberCtx(
  ctxs: Map<string, number>,
  agentId: string | undefined,
  ctx: number,
): void {
  const key = agentId ?? '-'
  if (ctxs.size >= CTX_CAP && !ctxs.has(key)) {
    const oldest = ctxs.keys().next().value
    if (oldest !== undefined) ctxs.delete(oldest)
  }
  ctxs.set(key, ctx)
}

/** 取走某 agent 的末次响应 ctx（turn.complete 消费即清；无记录返回 undefined，如实缺） */
export function consumeCtx(
  ctxs: Map<string, number>,
  agentId: string | undefined,
): number | undefined {
  const key = agentId ?? '-'
  const v = ctxs.get(key)
  ctxs.delete(key)
  return v
}

/** turn 的归属：主循环（无 agentId）记 '-'，子代理查映射，查不到（mod 重载丢状态）记 '?' */
export function agentTypeOf(
  types: ReadonlyMap<string, string>,
  agentId: string | undefined,
): string {
  if (agentId === undefined) return '-'
  return types.get(agentId) ?? '?'
}

/** agent-offer 会话内同类型去重：首次记 true，重复 false（容量超限丢最旧会话） */
export function offerFirstTime(
  offered: Map<string, Set<string>>,
  sid: string,
  type: string,
): boolean {
  let set = offered.get(sid)
  if (set === undefined) {
    if (offered.size >= OFFER_CAP) {
      const oldest = offered.keys().next().value
      if (oldest !== undefined) offered.delete(oldest)
    }
    set = new Set()
    offered.set(sid, set)
  }
  if (set.has(type)) return false
  set.add(type)
  return true
}

// —— 项目任务台账：marker 解析（纯函数，1.11.0）——

/** 交付链显式注册的 marker 关键字（design.md §4.1：`ainmm-task-register start|end ...`） */
export const TASK_MARKER = 'ainmm-task-register'

/** 解析结果：start 带 desc（行内剩余），end 只有 taskId */
export type TaskMarker = { action: 'start' | 'end'; taskId: string; desc: string }

/**
 * 解析 Bash 命令里的任务注册 marker（格式固定、空格分隔；引号由 echo 包裹时剥对称壳）。
 * 取含 marker 的第一行（一行一注册）；格式不对返回 null——脏 marker 静默忽略零副作用：
 * start 须有 taskId + 非空描述；end 须恰好一个 taskId；未知动作/缺参/多参一律拒。
 */
export function parseTaskMarker(command: string): TaskMarker | null {
  const line = command.split('\n').find((l) => l.includes(TASK_MARKER))
  if (line === undefined) return null
  const tokens = line
    .slice(line.indexOf(TASK_MARKER) + TASK_MARKER.length)
    .trim()
    .split(/\s+/)
    .filter((t) => t !== '')
  /** 剥首尾包裹引号（echo "..." / echo '...' 的壳落在 token 首尾；taskId 等取值不含引号） */
  const unq = (t: string): string => t.replace(/^["']+/, '').replace(/["']+$/, '')
  const action = unq(tokens[0] ?? '')
  if (action === 'end') {
    if (tokens.length !== 2) return null
    const taskId = unq(tokens[1] ?? '')
    return taskId === '' ? null : { action: 'end', taskId, desc: '' }
  }
  if (action === 'start') {
    if (tokens.length < 3) return null // start 必须带 taskId + 描述（缺即脏）
    const taskId = unq(tokens[1] ?? '')
    let desc = tokens.slice(2).join(' ')
    if (desc.startsWith('"') || desc.startsWith("'")) desc = desc.slice(1) // echo 包裹引号的壳
    if (desc.endsWith('"') || desc.endsWith("'")) desc = desc.slice(0, -1)
    return taskId === '' || desc.trim() === '' ? null : { action: 'start', taskId, desc }
  }
  return null
}

/** tool.call 的 Bash 命令串：e 顶层 command（真机形状），input.command/tool_input.command 防御式兜底 */
export function commandOf(e: unknown): string | undefined {
  const x = e as {
    command?: unknown
    input?: { command?: unknown }
    tool_input?: { command?: unknown }
  }
  if (typeof x.command === 'string') return x.command
  if (typeof x.input?.command === 'string') return x.input.command
  if (typeof x.tool_input?.command === 'string') return x.tool_input.command
  return undefined
}

/**
 * 「未执行」判定——被拒/报错的调用不产生任何台账副作用。
 * 形状依据（2026-10-22 headless spike 实测，证据 /tmp/lifeguard-spike/out/toolcall.jsonl）：
 * 权限被拒的 tool.call，next(e) 返回 `{ ref, isError: true, result: 'Error: <文案>', text: '<文案>' }`
 * ——不是 `{ deny }`；`{deny: reason}` 是 mod 主动拒收（handler 返回值）的形状，权限拒绝走
 * isError；tool.check 层则是 `{ decision: 'ask', reason }`。spawn 的权限拒绝确切形状未实测，
 * isError 判定系防御性同款。非对象/undefined/null 一律视为未执行（保守：宁不记不脏记）。
 */
export function resultNotRun(result: unknown): boolean {
  if (result === null || typeof result !== 'object') return true
  const r = result as { deny?: unknown; isError?: unknown }
  return 'deny' in r || !!r.isError
}

// —— 模块级状态（跨事件共享；validate 要求 $ 只传给模块顶层函数）——

/** agentId → subagent 类型（agent.spawn 的 next 结果带回 agentId，turn.complete 归型用） */
const agentTypes = new Map<string, string>()

/** agentId（'-'=主循环）→ 末次响应瞬时上下文（turn.step 记、turn.complete 消费即清） */
const lastCtx = new Map<string, number>()

/** agent-offer 的会话内去重表（sid → 已记类型集合） */
const offered = new Map<string, Set<string>>()

/** 本会话活跃任务（mod 实例即会话级；null = 无活跃任务——兜底注册与 turn 归账的判据） */
let activeTask: { taskId: string; desc: string; src: string } | null = null

/** 登记 agentId→类型映射（容量超限丢最旧） */
function rememberAgent(
  types: Map<string, string>,
  agentId: string | undefined,
  type: string,
): void {
  if (agentId === undefined || agentId === '') return
  if (types.size >= AGENT_MAP_CAP && !types.has(agentId)) {
    const oldest = types.keys().next().value
    if (oldest !== undefined) types.delete(oldest)
  }
  types.set(agentId, type)
}

/**
 * 注册 mod 的 hook：五类采集事件全部纯 observe——记账 fire-and-forget（不占事件链延迟），
 * 失败静默；.catch fail-open 保证 mod 挂了不阻塞任何事件。
 */
export function register(on: On, options: PluginOptions | undefined) {
  const enabled = isEnabled(options)

  // skill 真实展开（含来源/插件名——v2.1.299+；旧版记 -）
  on('skill.prompt', ($, e, next) => {
    if (enabled) {
      const src = skillSourceOf(e)
      void recordSkill($, e.skill, src.source, src.pluginName)
    }
    return next(e)
  }).catch(async (_$, _e, next) => next(_e))

  // agent 类型被提供给模型（死 agent 分母信号；会话内同类型去重）
  on('agent.offer', ($, e, next) => {
    if (enabled) void recordOffer($, e.agent, e.source)
    return next(e)
  }).catch(async (_$, _e, next) => next(_e))

  // 子代理真实启动（被拒不记——deny 或 isError，见 resultNotRun）；next 结果带回 agentId，
  // 登记归型映射。兜底注册（1.11.0）：本会话无活跃任务时建 auto-<sid8> 任务（显式注册到达后
  // 覆盖接管；被拒 / sid 拿不到不建——宁缺毋滥，该轮如实归「未关联」）。
  on('agent.spawn', async ($, e, next) => {
    const result = await next(e)
    if (enabled && !resultNotRun(result)) {
      rememberAgent(agentTypes, result.agentId, e.subagentType)
      void recordSpawn($, e.subagentType, result.model ?? '-')
      if (activeTask === null) {
        try {
          const sid = await $.session.id().catch(() => '')
          // 并发兜底护栏：sid 解析的 await 让出期间，另一并发 spawn 可能已置位活跃任务——
          // 复检后不再兜底（重复 auto 任务行）。非对称竞态窗口仅此一行，无锁可用，复检即护栏。
          if (sid !== '' && activeTask === null) {
            activeTask = { taskId: `auto-${sid.slice(0, 8)}`, desc: 'auto (fallback)', src: 'auto' }
            void recordTaskStart($, activeTask.taskId, activeTask.desc, activeTask.src)
          }
        } catch {
          // 静默红线：兜底判定失败不记、不阻塞
        }
      }
    }
    return result
  }).catch(async (_$, _e, next) => next(_e))

  // 每 turn 的 token 用量（含子代理 turn）；无 usage（零响应）不记。
  // 水位采集（1.17.0）：消费 turn.step 攒下的「末次响应 ctx」，行内附 ctx= 字段——
  // 求和口径算不出瞬时水位（多请求 turn 放大 N 倍），ctx 才是报告侧水位的真相源。
  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (enabled && e.usage !== undefined) {
      void recordTurn($, e.durationMs, e.usage, e.agentId, consumeCtx(lastCtx, e.agentId))
    }
    return result
  }).catch(async (_$, _e, next) => next(_e))

  // 末次响应瞬时上下文（水位采集，1.17.0）：turn.step 每请求结束后只在内存记 ctx——
  // 上下文单调增长，末次请求即本 turn 峰值；零 I/O 只动一个 Map，不占流式热路径。
  on('turn.step', async function* (_, e, next) {
    const result = yield* next(e)
    if (enabled) {
      const usage = (result as { usage?: { input_tokens?: number } } | undefined)?.usage
      if (usage && typeof usage.input_tokens === 'number') {
        rememberCtx(lastCtx, e.agentId, ctxOfUsage(usage))
      }
    }
    return result
  }).catch(async function* (_, _e, next) {
    return yield* next(_e)
  })

  // 项目任务显式注册（1.11.0）：交付链命令 echo 的 marker 经 Bash 或 PowerShell 到达，
  // 解析后代发 task-start/task-end（mod 持有真实 sid/cwd/sid_full，命令本身零副作用、
  // 转录可审计）。observe：next 直通在后；未执行判定（deny/权限拒绝 isError）——被拒的命令
  // 没执行，marker 不产生任何副作用；解析失败静默忽略；整体 try/catch fail-open。
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    const result = await next(e)
    handleTaskMarker($, enabled, e, result)
    return result
  }).catch(async (_$, _e, next) => next(_e))

  on('tool.call', { tool: 'PowerShell' }, async ($, e, next) => {
    const result = await next(e)
    handleTaskMarker($, enabled, e, result)
    return result
  }).catch(async (_$, _e, next) => next(_e))

  // 会话起点：清任务台账活跃状态（mod 实例即会话级，新会话起跑无活跃任务——兜底判定/turn 归账的干净起点）。
  // 带 { cwd: /.*/ } matcher（cwd 是 SessionStartInput 必有字段，正则全匹配=行为等价裸注册）：
  // 官方规则同一事件无 matcher 每插件只能注册一次；matcher-ful 声明保证与其他路 hook 合法共存。
  on('session.start', { cwd: /.*/ }, async ($, e, next) => {
    activeTask = null
    lastCtx.clear() // 水位表同复位（mod 实例即会话级，新会话干净起点；测试跨测试状态同理）
    return next(e)
  }).catch(async (_$, _e, next) => next(_e))
}

// —— 台账写入（$ 只出现在模块顶层函数里——validate 硬约束）——

/** 追加一行台账（fire-and-forget；Node 经 resolveNode 解析链定位，探测失败/全缺静默跳过，绝不阻塞事件链） */
function append(
  $: EngineInterface,
  etype: string,
  sid: string,
  cwd: string,
  parts: readonly string[],
): void {
  void resolveNode($)
    .then((node) => {
      if (node === null) return undefined
      return $.process.run(
        [
          node,
          `${$.plugin.root}/hooks/scripts/obs-capture.mjs`,
          '--append',
          etype,
          sid,
          cwd,
          ...parts,
        ],
        { timeoutMs: APPEND_TIMEOUT_MS },
      )
    })
    .catch(() => {}) // 静默红线：写失败不弹错
}

/** 取会话标识 [sid, cwd]；失败按空串记（CLI 侧照样成行） */
async function contextOf($: EngineInterface): Promise<[string, string]> {
  const sid = await $.session.id().catch(() => '')
  const cwd = await $.session.cwd().catch(() => '')
  return [sid, cwd]
}

/** skill.prompt 记账 */
async function recordSkill(
  $: EngineInterface,
  skill: string,
  source: string | undefined,
  pluginName: string | undefined,
): Promise<void> {
  try {
    const [sid, cwd] = await contextOf($)
    append($, 'skill-prompt', sid, cwd, [
      skillNameOf(skill, pluginName),
      `src=${source ?? '-'}`,
      `plugin=${pluginName ?? '-'}`,
    ])
  } catch {
    // 静默红线
  }
}

/** agent.spawn 记账 */
async function recordSpawn($: EngineInterface, subagentType: string, model: string): Promise<void> {
  try {
    const [sid, cwd] = await contextOf($)
    append($, 'agent-spawn', sid, cwd, [subagentType, `model=${model}`])
  } catch {
    // 静默红线
  }
}

/** agent.offer 记账（会话内同类型只记一次） */
async function recordOffer(
  $: EngineInterface,
  type: string,
  source: string | undefined,
): Promise<void> {
  try {
    const [sid, cwd] = await contextOf($)
    if (sid !== '' && !offerFirstTime(offered, sid, type)) return
    append($, 'agent-offer', sid, cwd, [type, `src=${source ?? '-'}`])
  } catch {
    // 静默红线
  }
}

/** turn.complete 记账；归账键与水位 ctx 都在 await 前先读（防后续事件改写状态），无则不加 */
async function recordTurn(
  $: EngineInterface,
  durationMs: number,
  usage: TurnUsageLike,
  agentId: string | undefined,
  ctx?: number,
): Promise<void> {
  const task = activeTask === null ? undefined : activeTask.taskId
  try {
    const [sid, cwd] = await contextOf($)
    const parts = turnPartsOf(durationMs, usage, agentTypeOf(agentTypes, agentId), ctx)
    if (task !== undefined) parts.push(`task=${task}`)
    append($, 'turn', sid, cwd, parts)
  } catch {
    // 静默红线
  }
}

/** 解析 Bash / PowerShell 命令里的任务 marker 并更新活跃任务（静默 fail-open）。 */
function handleTaskMarker($: EngineInterface, enabled: boolean, e: unknown, result: unknown): void {
  try {
    if (!enabled || resultNotRun(result)) return
    const cmd = commandOf(e)
    if (cmd === undefined || !cmd.includes(TASK_MARKER)) return
    const m = parseTaskMarker(cmd)
    if (m?.action === 'start') {
      activeTask = { taskId: m.taskId, desc: m.desc, src: 'delivery' }
      void recordTaskStart($, m.taskId, m.desc, 'delivery')
    } else if (m?.action === 'end') {
      if (activeTask !== null && activeTask.taskId === m.taskId) activeTask = null
      void recordTaskEnd($, m.taskId)
    }
  } catch {
    // 静默红线：marker 处理失败不影响命令执行
  }
}

/** 任务开始记账（显式 marker 或兜底；sid_full 用完整会话 id，报告侧精确回查、8 位兜底前缀） */
async function recordTaskStart(
  $: EngineInterface,
  task: string,
  desc: string,
  src: string,
): Promise<void> {
  try {
    const [sid, cwd] = await contextOf($)
    append($, 'task-start', sid, cwd, [
      `task=${task}`,
      `desc=${desc}`,
      `src=${src}`,
      `sid_full=${sid}`,
    ])
  } catch {
    // 静默红线
  }
}

/** 任务结项记账（显式 marker） */
async function recordTaskEnd($: EngineInterface, task: string): Promise<void> {
  try {
    const [sid, cwd] = await contextOf($)
    append($, 'task-end', sid, cwd, [`task=${task}`, 'src=delivery'])
  } catch {
    // 静默红线
  }
}
