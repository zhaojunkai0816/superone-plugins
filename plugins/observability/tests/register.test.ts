import type {
  AgentOfferInput,
  AgentSpawnInput,
  On,
  ProcessRunResult,
  TurnCompleteInput,
  TurnStepResult,
} from 'claude-code'
import { describe, expect, test, tier } from 'claude-code/testing'

import {
  agentTypeOf,
  commandOf,
  consumeCtx,
  ctxOfUsage,
  isEnabled,
  offerFirstTime,
  parseTaskMarker,
  rememberCtx,
  resultNotRun,
  skillNameOf,
  skillSourceOf,
  turnPartsOf,
  APPEND_TIMEOUT_MS,
  type TurnUsageLike,
} from '../hooks/register'

tier('user')

/** 冲刷 fire-and-forget 记账的微任务链（mod 侧 void 异步，不占事件链延迟） */
const schedule = (globalThis as unknown as { setTimeout: (cb: () => void, ms: number) => void })
  .setTimeout
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => schedule(resolve, 0))
}

const proc = (exitCode: number): ProcessRunResult =>
  ({
    exitCode,
    stdout: '',
    stderr: '',
    timedOut: false,
    killed: false,
  }) as unknown as ProcessRunResult

/**
 * 接一个模拟会话：session.id/cwd、process.run 打桩 + 四类事件底层自答（须在首调 $ 前注册）。
 * appends 收集每次 --append 的 [etype, sid, cwd, 载荷...]；runs 收集完整 argv 供形状断言。
 * spawnDeny/toolDeny 是闭包开关（on 不能在首调 $ 后再注册）：deny=true 底层改答 mod 主动
 * 拒收形状 {deny}；isError=true 改答权限拒绝形状（2026-10-22 headless spike 实测：
 * { ref, isError: true, result: 'Error: …', text: '…' }，证据 /tmp/lifeguard-spike/out/toolcall.jsonl）。
 */
type DenySwitch = { deny?: boolean; isError?: boolean }

/** 权限拒绝的真实形状（spike 实测；spawn 侧未实测，测试按同款构造） */
const PERMISSION_DENIED = {
  ref: 1,
  isError: true as const,
  result: 'Error: needs approval',
  text: 'Error: needs approval',
}

function wire(on: On, sid = 'sess-0001', spawnDeny: DenySwitch = {}, toolDeny: DenySwitch = {}) {
  const appends: string[][] = []
  const runs: string[][] = []
  const commands: string[] = []
  const paneOpens: { id: string; focus?: boolean }[] = []
  /** turn.step 桩应答的 usage（null = 中断零响应；测试中途可翻转） */
  const stepUsage = { value: USAGE as typeof USAGE | null }
  on('session.id', () => ({ value: sid }))
  on('session.cwd', () => ({ value: '/work/app' }))
  on('session.start', () => ({ cwd: '/work/app' })) // 测试环境无引擎实现，底层自答
  on('command.register', (_$, e) => {
    commands.push(e.name)
    return { value: { command: e.name } }
  })
  on('command.run', () => ({ text: '' }))
  on('ui.open', (_$, e) => {
    paneOpens.push({ id: e.id, focus: e.focus })
    return { value: { isPlaced: true } }
  })
  on('ui.invalidate', () => ({ value: undefined }))
  on('process.run', (_$, e) => {
    const [program, script, flag, ...rest] = e.argv
    if (String(script) === '--version') {
      // 解释器探测桩:仅 node 应答可用 → resolveNode 跨平台稳定解析出 node(探测不记入 runs)
      return { value: proc(program === 'node' ? 0 : 1) }
    }
    runs.push([...e.argv])
    if (program === 'node' && String(script).endsWith('obs-bridge.mjs') && flag === '--append') {
      expect(e.init?.timeoutMs, 'append 带超时兜底').toBe(APPEND_TIMEOUT_MS)
      appends.push(rest)
      return { value: proc(0) }
    }
    return { value: proc(1) }
  })
  on('skill.prompt', (_$, e) => ({ text: e.text }))
  on('agent.offer', () => ({ isOffered: true }))
  on('agent.spawn', () =>
    spawnDeny.deny ? { deny: 'refused' } : { model: 'claude-opus-5', agentId: 'agent-1' },
  ) // spawn 桩引擎只认 { model } / { deny }（isError 形状不可表达，见台账 describe 尾注）
  on('turn.complete', () => ({ text: '' }))
  // turn.step 是流式事件，stub 须为异步生成器（test.md：yield 流片段，return 整请求结果）
  on('turn.step', async function* (_$, e) {
    yield { kind: 'text', index: 0, text: 'ok' }
    const x = e as { turnId?: unknown; index?: unknown }
    return {
      turnId: x.turnId,
      index: x.index,
      answer: 'ok',
      toolUses: [],
      stopReason: 'end_turn',
      usage: stepUsage.value,
    } as unknown as TurnStepResult
  })
  on('tool.call', () =>
    toolDeny.deny ? { deny: 'refused' } : toolDeny.isError ? PERMISSION_DENIED : { result: 'ran' },
  ) // tool.call 底层自答（任务 marker 测试驱动用）
  return { appends, runs, commands, paneOpens, stepUsage }
}

/** skill.prompt 驱动入参（带 v2.1.299+ 来源字段——本地 d.ts 未收录，断言收窄） */
const skillEvent = (over: Record<string, string>) =>
  ({ skill: 'commit', text: '# commit guide', ...over }) as { skill: string; text: string }

const USAGE: TurnUsageLike = {
  input_tokens: 1200,
  output_tokens: 340,
  cache_read_input_tokens: 45000,
  cache_creation_input_tokens: 800,
  model: 'claude-opus-5',
}

const TURN = (over: Record<string, unknown> = {}): TurnCompleteInput =>
  ({
    answer: 'done',
    durationMs: 5300,
    isAborted: false,
    turnId: 'turn-1',
    reason: 'answer',
    ...over,
  }) as TurnCompleteInput

const SPAWN = (over: Record<string, unknown> = {}): AgentSpawnInput =>
  ({
    tool_use_id: 'tu-1',
    prompt: '审查这段代码',
    description: '代码审查',
    subagentType: 'superteam:code-reviewer',
    provider: { plugin: 'engine', tier: 'core' as const },
    parentModel: 'claude-opus-5',
    background: false,
    fork: false,
    ...over,
  }) as AgentSpawnInput

/** 会话起跑事件（session.start 驱动——顺带复位任务台账活跃状态，模块级状态跨测试不复位） */
const START = { surface: 'terminal' as const, isInteractive: true, cwd: '/work/app' }

describe('register 纯函数', () => {
  test('isEnabled：缺省开；AINMM_OBS_ENABLED=false 关', () => {
    expect(isEnabled(undefined)).toBe(true)
    expect(isEnabled({})).toBe(true)
    expect(isEnabled({ AINMM_OBS_ENABLED: true })).toBe(true)
    expect(isEnabled({ AINMM_OBS_ENABLED: false })).toBe(false)
  })

  test('skillNameOf：裸名+插件名拼 plugin:skill；已带命名空间/无插件名原样', () => {
    expect(skillNameOf('commit', 'plugin-dev')).toBe('plugin-dev:commit')
    expect(skillNameOf('better-harness:better-project-harness', 'ainmm')).toBe('better-harness:better-project-harness')
    expect(skillNameOf('commit', undefined)).toBe('commit')
    expect(skillNameOf('commit', '')).toBe('commit')
  })

  test('skillSourceOf：字符串字段取出；非字符串/缺失 → undefined（旧版运行时）', () => {
    expect(skillSourceOf(skillEvent({ source: 'plugin', pluginName: 'plugin-dev' }))).toEqual({
      source: 'plugin',
      pluginName: 'plugin-dev',
    })
    expect(skillSourceOf({ skill: 'commit' })).toEqual({})
    expect(
      skillSourceOf(skillEvent({ source: 'plugin', pluginName: 42 as unknown as string })),
    ).toEqual({ source: 'plugin' })
  })

  test('turnPartsOf：dur/in/out/cache_r/cache_w/model/agent 七段；ctx 有值附第八段（水位）', () => {
    expect(turnPartsOf(5300, USAGE, '-')).toEqual([
      'dur=5300',
      'in=1200',
      'out=340',
      'cache_r=45000',
      'cache_w=800',
      'model=claude-opus-5',
      'agent=-',
    ])
    expect(turnPartsOf(5300, USAGE, '-', 47000)).toEqual([
      'dur=5300',
      'in=1200',
      'out=340',
      'cache_r=45000',
      'cache_w=800',
      'model=claude-opus-5',
      'agent=-',
      'ctx=47000',
    ])
    expect(turnPartsOf(99.6, USAGE, 'x')).toContain('dur=100')
  })

  test('ctxOfUsage：三段和（Anthropic 语义 ≈ 完整 prompt）；字段缺失按 0（翻译防御）', () => {
    expect(ctxOfUsage(USAGE)).toBe(47000)
    expect(ctxOfUsage({ input_tokens: 100 })).toBe(100)
    expect(ctxOfUsage({ input_tokens: 100, cache_read_input_tokens: 50 })).toBe(150)
    expect(ctxOfUsage({})).toBe(0)
  })

  test('rememberCtx/consumeCtx：按 agentId 键独立、消费即清、未记 undefined、超限丢最旧', () => {
    const ctxs = new Map<string, number>()
    rememberCtx(ctxs, undefined, 1) // 主循环键 '-'
    rememberCtx(ctxs, 'agent-1', 2)
    expect(consumeCtx(ctxs, undefined)).toBe(1)
    expect(consumeCtx(ctxs, undefined)).toBeUndefined() // 消费即清
    expect(consumeCtx(ctxs, 'agent-2')).toBeUndefined() // 未记如实缺
    expect(consumeCtx(ctxs, 'agent-1')).toBe(2) // 子代理键独立
    for (let i = 0; i < 512; i++) rememberCtx(ctxs, `k${i}`, i)
    rememberCtx(ctxs, 'k-new', 1000) // 超限丢最旧（k0）
    expect(ctxs.has('k0')).toBe(false)
    expect(ctxs.has('k-new')).toBe(true)
  })

  test('agentTypeOf：主循环 -；已知映射取名；未知 ?', () => {
    const types = new Map([['agent-1', 'Explore']])
    expect(agentTypeOf(types, undefined)).toBe('-')
    expect(agentTypeOf(types, 'agent-1')).toBe('Explore')
    expect(agentTypeOf(types, 'agent-9')).toBe('?')
  })

  test('offerFirstTime：同会话同类型只记一次，不同类型/不同会话各记一次', () => {
    const offered = new Map<string, Set<string>>()
    expect(offerFirstTime(offered, 's1', 'Explore')).toBe(true)
    expect(offerFirstTime(offered, 's1', 'Explore')).toBe(false)
    expect(offerFirstTime(offered, 's1', 'Plan')).toBe(true)
    expect(offerFirstTime(offered, 's2', 'Explore')).toBe(true)
  })
})

describe('register 事件流', () => {
  test('skill.prompt：记 skill-prompt 行（缺来源字段记 -），文本原样直通', async ($, on) => {
    const { appends } = wire(on)
    const back = await $.skill.prompt(skillEvent({}))
    expect(back).toEqual({ text: '# commit guide' }) // 纯 observe：底层原样
    await flush()
    // 测试引擎会给驱动事件补 source（本例 built-in）——src= 如实记引擎给的值；
    // pluginName 引擎不补 → 记 -（对应旧版 Claude Code 无来源字段的运行时）
    expect(appends).toEqual([
      ['skill-prompt', 'sess-0001', '/work/app', 'commit', 'src=built-in', 'plugin=-'],
    ])
  })

  test('skill.prompt：裸名 + pluginName 来源 → 拼 plugin:skill 入账', async ($, on) => {
    const { appends } = wire(on)
    await $.skill.prompt(skillEvent({ source: 'plugin', pluginName: 'plugin-dev' }))
    await flush()
    expect(appends[0]?.[3]).toBe('plugin-dev:commit')
    expect(appends[0]?.[4]).toBe('src=plugin')
    expect(appends[0]?.[5]).toBe('plugin=plugin-dev')
  })

  test('agent.spawn：启动成功记 agent-spawn（含模型）+ 兜底建 auto 任务；deny 不记', async ($, on) => {
    const spawnDeny = { deny: false }
    const { appends } = wire(on, 'sess-spawn', spawnDeny)
    await $.session.start(START) // 复位任务台账活跃状态（模块级状态跨测试不复位）
    const started = await $.agent.spawn(SPAWN({ subagentType: 'Explore' }))
    expect(started).toEqual({ model: 'claude-opus-5', agentId: 'agent-1' }) // 结果直通
    spawnDeny.deny = true // 底层改答拒绝启动
    const denied = await $.agent.spawn(SPAWN({ subagentType: 'Plan' }))
    expect(denied).toEqual({ deny: 'refused' })
    await flush()
    expect(appends).toEqual([
      // 首个成功 spawn 时本会话无活跃任务 → 兜底注册 auto 任务（1.11.0）；deny 不兜底不再记
      ['agent-spawn', 'sess-spawn', '/work/app', 'Explore', 'model=claude-opus-5'],
      [
        'task-start',
        'sess-spawn',
        '/work/app',
        'task=auto-sess-spa',
        'desc=auto (fallback)',
        'src=auto',
        'sid_full=sess-spawn',
      ],
    ])
  })

  test('turn.complete：usage 入账且子代理经映射归型；无 usage 的 turn 不记', async ($, on) => {
    const { appends } = wire(on)
    await $.session.start(START) // 复位任务台账活跃状态
    await $.agent.spawn(SPAWN({ subagentType: 'superteam:code-reviewer' })) // 建 agent-1 映射（无活跃 → 兜底 auto 任务）
    await $.turn.complete(TURN({ agentId: 'agent-1', usage: USAGE }))
    await $.turn.complete(TURN({ usage: USAGE })) // 主循环 turn
    await $.turn.complete(TURN({ agentId: 'agent-1', usage: undefined })) // 零响应：不落行
    await flush()
    expect(appends).toEqual([
      ['agent-spawn', 'sess-0001', '/work/app', 'superteam:code-reviewer', 'model=claude-opus-5'],
      [
        'task-start',
        'sess-0001',
        '/work/app',
        'task=auto-sess-000',
        'desc=auto (fallback)',
        'src=auto',
        'sid_full=sess-0001',
      ],
      [
        'turn',
        'sess-0001',
        '/work/app',
        'dur=5300',
        'in=1200',
        'out=340',
        'cache_r=45000',
        'cache_w=800',
        'model=claude-opus-5',
        'agent=superteam:code-reviewer',
        'task=auto-sess-000', // 活跃任务存在 → turn 载荷带归账键
      ],
      [
        'turn',
        'sess-0001',
        '/work/app',
        'dur=5300',
        'in=1200',
        'out=340',
        'cache_r=45000',
        'cache_w=800',
        'model=claude-opus-5',
        'agent=-',
        'task=auto-sess-000',
      ],
    ])
  })

  test('turn.step 记末次响应 ctx，turn.complete 消费落 ctx= 字段；无 step/零响应不带 ctx', async ($, on) => {
    const { appends, stepUsage } = wire(on, 'sessctx01')
    await $.session.start(START) // 复位任务台账与水位表
    const driveStep = (over: Record<string, unknown> = {}) =>
      $.turn.step({ turnId: 't', index: 0, model: 'claude-opus-5', messageCount: 1, ...over })
    const readAll = async (s: ReturnType<typeof $.turn.step>) => {
      let r = await s.next()
      while (r.done !== true) r = await s.next()
    }
    await readAll(driveStep()) // 主循环 step：ctx 入表
    await $.turn.complete(TURN({ usage: USAGE })) // complete 消费 → 行带 ctx=
    await readAll(driveStep({ agentId: 'agent-1' })) // 子代理键独立
    await $.turn.complete(TURN({ agentId: 'agent-1', usage: USAGE }))
    await $.turn.complete(TURN({ usage: USAGE })) // 无 step 的 turn：不带 ctx（如实缺）
    stepUsage.value = null // 零响应（中断）：usage null 不记 ctx
    await readAll(driveStep())
    await $.turn.complete(TURN({ usage: USAGE }))
    await flush()
    const turns = appends.filter((a) => a[0] === 'turn')
    expect(turns).toHaveLength(4)
    expect(turns[0]).toContain('ctx=47000') // 1200 + 45000 + 800
    expect(turns[1]).toContain('ctx=47000')
    expect(turns[2]?.some((p) => p.startsWith('ctx='))).toBe(false)
    expect(turns[3]?.some((p) => p.startsWith('ctx='))).toBe(false)
  })

  test('agent.offer：同会话同类型去重，跨类型各记一次', async ($, on) => {
    const { appends } = wire(on, 'sess-offer')
    const OFFER = {
      description: '',
      source: 'plugin',
      provider: { plugin: 'engine', tier: 'core' as const },
    }
    await $.agent.offer({ agent: 'Explore', ...OFFER } as AgentOfferInput)
    await $.agent.offer({ agent: 'Explore', ...OFFER } as AgentOfferInput)
    await $.agent.offer({ agent: 'Plan', ...OFFER } as AgentOfferInput)
    await flush()
    expect(appends).toEqual([
      ['agent-offer', 'sess-offer', '/work/app', 'Explore', 'src=plugin'],
      ['agent-offer', 'sess-offer', '/work/app', 'Plan', 'src=plugin'],
    ])
  })

  test('append 走单写入口：node + 插件内 obs-bridge.mjs --append', async ($, on) => {
    const { runs } = wire(on, 'sess-append')
    await $.skill.prompt(skillEvent({}))
    await flush()
    const argv = runs[0] ?? []
    expect(argv[0]).toBe('node')
    expect(String(argv[1])).toContain('obs-bridge.mjs')
    expect(argv[2]).toBe('--append')
  })
})

describe('项目任务台账（1.11.0）', () => {
  test('parseTaskMarker：echo 引号包裹/单引号/裸命令皆可解析，desc 取行内剩余并剥引号壳', () => {
    expect(parseTaskMarker('echo "ainmm-task-register start epic-x/s1 实现登录"')).toEqual({
      action: 'start',
      taskId: 'epic-x/s1',
      desc: '实现登录',
    })
    expect(parseTaskMarker("echo 'ainmm-task-register start t1 multi word desc'")).toEqual({
      action: 'start',
      taskId: 't1',
      desc: 'multi word desc',
    })
    expect(parseTaskMarker('ainmm-task-register start t2 修复 登录 页')).toEqual({
      action: 'start',
      taskId: 't2',
      desc: '修复 登录 页',
    })
    expect(parseTaskMarker('echo "ainmm-task-register end epic-x/s1"')).toEqual({
      action: 'end',
      taskId: 'epic-x/s1',
      desc: '',
    })
  })

  test('parseTaskMarker：畸形一律 null（缺参/未知动作/end 多参/grep 误含 marker 片段）', () => {
    expect(parseTaskMarker('ainmm-task-register')).toBeNull()
    expect(parseTaskMarker('ainmm-task-register start')).toBeNull()
    expect(parseTaskMarker('ainmm-task-register start only-id')).toBeNull() // start 缺描述
    expect(parseTaskMarker('ainmm-task-register begin t1 x')).toBeNull() // 未知动作
    expect(parseTaskMarker('ainmm-task-register end')).toBeNull() // end 缺 id
    expect(parseTaskMarker('ainmm-task-register end t1 extra')).toBeNull() // end 多参
    expect(parseTaskMarker('grep "ainmm-task-register start" hooks/register.ts')).toBeNull() // 引号不对称不误解析
    expect(parseTaskMarker('echo "无关命令"')).toBeNull() // 无 marker
  })

  test('commandOf：e 顶层 command 优先，input.command / tool_input.command 兜底，非串 undefined', () => {
    expect(commandOf({ command: 'ls' })).toBe('ls')
    expect(commandOf({ input: { command: 'git status' } })).toBe('git status')
    expect(commandOf({ tool_input: { command: 'pwd' } })).toBe('pwd')
    expect(commandOf({ command: 42 })).toBeUndefined()
    expect(commandOf({})).toBeUndefined()
  })

  test('marker start：落 task-start（含 sid_full 回查线索）并置活跃，后续 turn 行带 task=', async ($, on) => {
    const { appends } = wire(on, 'sessmk01')
    await $.session.start(START)
    await $.tool.call({
      tool: 'Bash',
      command: 'echo "ainmm-task-register start epic-x/s1 实现登录"',
    })
    await $.turn.complete(TURN({ usage: USAGE }))
    await flush()
    expect(appends).toEqual([
      [
        'task-start',
        'sessmk01',
        '/work/app',
        'task=epic-x/s1',
        'desc=实现登录',
        'src=delivery',
        'sid_full=sessmk01',
      ],
      [
        'turn',
        'sessmk01',
        '/work/app',
        'dur=5300',
        'in=1200',
        'out=340',
        'cache_r=45000',
        'cache_w=800',
        'model=claude-opus-5',
        'agent=-',
        'task=epic-x/s1',
      ],
    ])
  })

  test('marker end：落 task-end；活跃 id 相符才清活跃，end 别的 id 不影响', async ($, on) => {
    const { appends } = wire(on, 'sessmk02')
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'echo "ainmm-task-register start t-a 任务甲"' })
    await $.tool.call({ tool: 'Bash', command: 'echo "ainmm-task-register end t-other"' })
    await $.turn.complete(TURN({ usage: USAGE }))
    await $.tool.call({ tool: 'Bash', command: 'echo "ainmm-task-register end t-a"' })
    await $.turn.complete(TURN({ usage: USAGE }))
    await flush()
    const turns = appends.filter((a) => a[0] === 'turn')
    expect(turns[0]?.at(-1)).toBe('task=t-a') // end 的是别的 id：活跃仍在
    expect(turns[1]?.some((p) => p.startsWith('task='))).toBe(false) // end 活跃 id：清空，turn 无归账键
    expect(appends.filter((a) => a[0] === 'task-end')).toEqual([
      ['task-end', 'sessmk02', '/work/app', 'task=t-other', 'src=delivery'],
      ['task-end', 'sessmk02', '/work/app', 'task=t-a', 'src=delivery'],
    ])
  })

  test('串行覆盖：同会话新 start 覆盖旧活跃（隐式取代），后续 turn 归新任务', async ($, on) => {
    const { appends } = wire(on, 'sessmk03')
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ainmm-task-register start t-old 旧任务' })
    await $.tool.call({ tool: 'Bash', command: 'ainmm-task-register start t-new 新任务' })
    await $.turn.complete(TURN({ usage: USAGE }))
    await flush()
    expect(appends.filter((a) => a[0] === 'task-start')).toHaveLength(2)
    const turn = appends.find((a) => a[0] === 'turn')
    expect(turn?.at(-1)).toBe('task=t-new')
  })

  test('畸形 marker：零 emit 零异常（脏指令不留脏账），后续 turn 无 task=', async ($, on) => {
    const { appends } = wire(on, 'sessmk04')
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'echo "ainmm-task-register"' })
    await $.tool.call({ tool: 'Bash', command: 'ainmm-task-register start only-id' })
    await $.tool.call({ tool: 'Bash', command: 'ainmm-task-register begin t1 x' })
    await $.tool.call({ tool: 'Bash', command: 'ainmm-task-register end' })
    await $.tool.call({ tool: 'Bash', command: 'ainmm-task-register end t1 extra' })
    await $.turn.complete(TURN({ usage: USAGE }))
    await flush()
    expect(appends).toEqual([
      [
        'turn',
        'sessmk04',
        '/work/app',
        'dur=5300',
        'in=1200',
        'out=340',
        'cache_r=45000',
        'cache_w=800',
        'model=claude-opus-5',
        'agent=-',
      ],
    ])
  })

  test('兜底注册：无活跃时 agent.spawn 建 auto 任务（src=auto），turn 归 auto；显式注册到达后接管', async ($, on) => {
    const { appends } = wire(on, 'sessfb01')
    await $.session.start(START)
    await $.agent.spawn(SPAWN({})) // 无活跃 → 兜底 auto
    await $.turn.complete(TURN({ usage: USAGE })) // 归 auto
    await $.tool.call({ tool: 'Bash', command: 'ainmm-task-register start spec-1 交付任务' }) // 显式接管
    await $.turn.complete(TURN({ usage: USAGE })) // 改归显式
    await flush()
    const starts = appends.filter((a) => a[0] === 'task-start')
    expect(starts).toEqual([
      [
        'task-start',
        'sessfb01',
        '/work/app',
        'task=auto-sessfb01',
        'desc=auto (fallback)',
        'src=auto',
        'sid_full=sessfb01',
      ],
      [
        'task-start',
        'sessfb01',
        '/work/app',
        'task=spec-1',
        'desc=交付任务',
        'src=delivery',
        'sid_full=sessfb01',
      ],
    ])
    const turns = appends.filter((a) => a[0] === 'turn')
    expect(turns[0]?.at(-1)).toBe('task=auto-sessfb01')
    expect(turns[1]?.at(-1)).toBe('task=spec-1')
  })

  test('deny 的 marker 命令：零 emit 零状态变化（被拒不产生脏账）', async ($, on) => {
    const toolDeny = { deny: false }
    const { appends } = wire(on, 'sessmk05', { deny: false }, toolDeny)
    await $.session.start(START)
    toolDeny.deny = true // 底层改答拒绝：echo 没执行，marker 不生效
    await $.tool.call({ tool: 'Bash', command: 'echo "ainmm-task-register start t-deny 被拒任务"' })
    toolDeny.deny = false
    await $.turn.complete(TURN({ usage: USAGE })) // 活跃任务未被置位：turn 无归账键
    await flush()
    expect(appends.filter((a) => a[0] === 'task-start')).toEqual([])
    expect(appends.filter((a) => a[0] === 'turn')).toEqual([
      [
        'turn',
        'sessmk05',
        '/work/app',
        'dur=5300',
        'in=1200',
        'out=340',
        'cache_r=45000',
        'cache_w=800',
        'model=claude-opus-5',
        'agent=-',
      ],
    ])
  })

  test('resultNotRun：deny 主动拒收与 isError 权限拒绝都算未执行，成功结果不算', () => {
    expect(resultNotRun({ deny: 'refused' })).toBe(true) // mod 主动拒收形状
    expect(resultNotRun(PERMISSION_DENIED)).toBe(true) // 权限拒绝（spike 实测形状）
    expect(resultNotRun({ result: 'ran' })).toBe(false)
    expect(resultNotRun({ model: 'claude-opus-5', agentId: 'agent-1' })).toBe(false)
    expect(resultNotRun(undefined)).toBe(true)
    expect(resultNotRun(null)).toBe(true)
    expect(resultNotRun('Error: x')).toBe(true) // 非对象保守视为未执行
  })

  test('marker 命令权限被拒（isError 形状）：零 emit 零状态变化（被拒不产生脏账）', async ($, on) => {
    const toolDeny: DenySwitch = { isError: true }
    const { appends } = wire(on, 'sessmk06', {}, toolDeny)
    await $.session.start(START)
    await $.tool.call({
      tool: 'Bash',
      command: 'echo "ainmm-task-register start t-iserr 被拒任务"',
    })
    await $.turn.complete(TURN({ usage: USAGE })) // 活跃任务未被置位：turn 无归账键
    await flush()
    expect(appends.filter((a) => a[0] === 'task-start')).toEqual([])
    expect(appends.filter((a) => a[0] === 'turn')).toEqual([
      [
        'turn',
        'sessmk06',
        '/work/app',
        'dur=5300',
        'in=1200',
        'out=340',
        'cache_r=45000',
        'cache_w=800',
        'model=claude-opus-5',
        'agent=-',
      ],
    ])
  })

  // spawn 权限拒绝（isError 形状）不可经桩驱动：测试引擎对 agent.spawn 桩只认
  // { model } / { deny } 两种应答，isError 形状被拒收（HooksError: no implementation）。
  // 防御覆盖由 resultNotRun 单测（isError → true）承担；运行时判定与 marker 的
  // isError 用例同款（resultNotRun）。

  test('已有显式活跃任务时 spawn 不发兜底；deny 的 spawn 也不发', async ($, on) => {
    const spawnDeny = { deny: false }
    const { appends } = wire(on, 'sessfb02', spawnDeny)
    await $.session.start(START)
    await $.tool.call({ tool: 'Bash', command: 'ainmm-task-register start spec-2 已有任务' })
    await $.agent.spawn(SPAWN({})) // 活跃存在 → 不兜底
    spawnDeny.deny = true
    await $.agent.spawn(SPAWN({})) // deny → 不兜底
    await flush()
    expect(appends.filter((a) => a[0] === 'task-start')).toEqual([
      [
        'task-start',
        'sessfb02',
        '/work/app',
        'task=spec-2',
        'desc=已有任务',
        'src=delivery',
        'sid_full=sessfb02',
      ],
    ])
    expect(appends.filter((a) => a[0] === 'agent-spawn')).toHaveLength(1) // 仅首个成功 spawn 记启动
  })

  test('PowerShell marker start/end 与 Bash 同口径归账（Windows 兼容）', async ($, on) => {
    const { appends } = wire(on, 'sessps01')
    await $.session.start(START)
    await $.tool.call({
      tool: 'PowerShell',
      command: 'Write-Output "ainmm-task-register start spec-ps Windows任务"',
    })
    await $.turn.complete(TURN({ usage: USAGE }))
    await $.tool.call({
      tool: 'PowerShell',
      command: 'Write-Output "ainmm-task-register end spec-ps"',
    })
    await flush()
    expect(appends.filter((a) => a[0] === 'task-start')).toEqual([
      [
        'task-start',
        'sessps01',
        '/work/app',
        'task=spec-ps',
        'desc=Windows任务',
        'src=delivery',
        'sid_full=sessps01',
      ],
    ])
    expect(appends.find((a) => a[0] === 'turn')).toContain('task=spec-ps')
    expect(appends.filter((a) => a[0] === 'task-end')).toEqual([
      ['task-end', 'sessps01', '/work/app', 'task=spec-ps', 'src=delivery'],
    ])
  })
})
