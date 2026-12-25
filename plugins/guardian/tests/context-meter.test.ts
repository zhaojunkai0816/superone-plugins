import type {
  On,
  SessionContextUsage,
  SessionMeasureInput,
  SessionUsage,
  TurnCompleteInput,
  TurnStepResult,
  UsageUnit,
} from 'claude-code'
import { describe, expect, test, tier } from 'claude-code/testing'

import {
  avgIncrementOf,
  estimateTurnsLeft,
  fmtTokens,
  fullWarningText,
  meterLineOf,
  percentOf,
  seriesSinceCompact,
  tierOf,
  AVG_WINDOW_DIFFS,
  CRITICAL_PERCENT,
  DEFAULT_WINDOW_TOKENS,
  ESTIMATE_MIN_DIFFS,
  FALLBACK_POINTS,
  HANDOFF_PERCENT,
  WARN_PERCENT,
} from '../hooks/context-meter'

tier('user')

/** 冲刷 fire-and-forget 的微任务链（turn.complete 里 void 异步，不占事件链延迟） */
const schedule = (globalThis as unknown as { setTimeout: (cb: () => void, ms: number) => void })
  .setTimeout
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => schedule(resolve, 0))
}

const measure = (context: Partial<SessionContextUsage>): SessionMeasureInput => ({
  changed: ['context'] as UsageUnit[],
  rateLimits: [],
  context: context as SessionContextUsage,
})

/**
 * 模拟会话：上下文水位需要 session.usage、ui.status/toast、session.measure/compact。
 * 桩全部在首调 $ 前注册；运行中翻转用闭包状态。
 * sid 每条测试唯一：会话对表发现 sid 变化即清零状态——测试隔离与对表行为同点验证。
 */
let wireSeq = 0
function wire(on: On) {
  const sidRef = { value: `lg-sess-${++wireSeq}` }
  const statuses: (string | undefined)[] = []
  const toasts: string[] = []
  const uiFails = { on: false }
  const usageRef: { value: SessionUsage } = {
    value: {
      startedAt: 0,
      context: { window: DEFAULT_WINDOW_TOKENS },
      rateLimits: [],
      cost: { usd: 0 },
    } as SessionUsage,
  }
  const usageSummaryRef: { value: SessionUsage } = {
    value: {
      startedAt: 0,
      context: { window: DEFAULT_WINDOW_TOKENS },
      rateLimits: [],
      cost: { usd: 0 },
    } as SessionUsage,
  }
  /** turn.step 桩应答的 usage（in+cache_r+cache_w 即该响应的上下文；null = 零响应） */
  const stepUsage = {
    value: {
      input_tokens: 100_000,
      output_tokens: 10,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
      model: 'deepseek',
    } as {
      input_tokens: number
      output_tokens: number
      cache_read_input_tokens: number
      cache_creation_input_tokens: number
      model: string
    } | null,
  }
  on('session.id', () => ({ value: sidRef.value }))
  on('session.start', () => ({ cwd: '/work/app' })) // 核心 session.start 事件底层自答
  on('ui.status', (_$, e) => {
    if (uiFails.on) throw new Error('no ui')
    statuses.push(e.text)
    return { value: undefined }
  })
  on('ui.toast', (_$, e) => {
    if (uiFails.on) throw new Error('no ui')
    toasts.push(e.text)
    return { value: undefined }
  })
  on('session.usage', (_$, e) => ({
    value:
      (e as { breakdown?: string }).breakdown === 'summary'
        ? usageSummaryRef.value
        : usageRef.value,
  }))
  on('session.measure', (_$, e) => ({
    changed: [...((e as { changed?: UsageUnit[] }).changed ?? [])],
  }))
  on('session.compact', () => ({ skip: 'stub' }))
  on('turn.complete', () => ({ text: '' }))
  on('agent.list', () => ({
    value: [
      {
        id: 'agent-x',
        type: 'agile:dev',
        description: 'subtask',
        status: 'running',
        kind: 'local_agent',
        taskStatus: 'running',
        label: 'subtask',
        startTime: 0,
        cwd: '/work',
        tokenCount: 0,
        tokenSamples: [],
        hasRow: false,
      },
    ],
  }))
  // turn.step 是流式事件，stub 须为异步生成器（yield 流片段，return 整请求结果）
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
  return { sidRef, statuses, toasts, uiFails, usageRef, usageSummaryRef, stepUsage }
}

/** 1M 窗口下按百分比造 usage 读数（tokens = pct × 10000） */
const usageAt = (pct: number, window = DEFAULT_WINDOW_TOKENS): SessionUsage =>
  ({
    startedAt: 0,
    context: { tokens: Math.round((pct / 100) * window), window, percent: pct },
    rateLimits: [],
    cost: { usd: 0 },
  }) as SessionUsage

/** 状态行常驻尾缀：完整会话 id（meterLineOf 输出对齐会话流水目录名） */
const sidOf = (sidRef: { value: string }): string => ` · ${sidRef.value}`

/** summary 读数（refreshCompactLine 走 breakdown:summary 时回答） */
const summaryAt = (compactLine: number, window = DEFAULT_WINDOW_TOKENS): SessionUsage =>
  ({
    startedAt: 0,
    context: { window, breakdown: { autoCompactThreshold: compactLine } },
    rateLimits: [],
    cost: { usd: 0 },
  }) as unknown as SessionUsage

const TURN = (over: Record<string, unknown> = {}): TurnCompleteInput =>
  ({
    answer: 'done',
    durationMs: 5300,
    isAborted: false,
    turnId: 't',
    reason: 'answer',
    ...over,
  }) as TurnCompleteInput

/** 压缩事件驱动入参（引擎约束：压缩至少留一条消息） */
const COMPACT = {
  trigger: 'auto' as const,
  messages: [{ role: 'user' as const, text: '压缩前', toolUses: [] }],
}

/** 会话起跑事件驱动入参（session.start 画初始水位行） */
const START = { surface: 'terminal' as const, isInteractive: true, cwd: '/work/app' }

describe('上下文水位纯函数', () => {
  test('fmtTokens：k / M 缩写', () => {
    expect(fmtTokens(10_000)).toBe('10k')
    expect(fmtTokens(1_234)).toBe('1.2k')
    expect(fmtTokens(150_000)).toBe('150k')
    expect(fmtTokens(2_000_000)).toBe('2M')
    expect(fmtTokens(undefined)).toBe('0')
  })

  test('tierOf：<60 安全、60–69 软提示、70–84 交接、≥85 临终；非法 undefined', () => {
    expect(tierOf(WARN_PERCENT - 1)).toBe('safe')
    expect(tierOf(WARN_PERCENT)).toBe('warn')
    expect(tierOf(HANDOFF_PERCENT - 1)).toBe('warn')
    expect(tierOf(HANDOFF_PERCENT)).toBe('handoff')
    expect(tierOf(CRITICAL_PERCENT - 1)).toBe('handoff')
    expect(tierOf(CRITICAL_PERCENT)).toBe('critical')
    expect(tierOf(undefined)).toBeUndefined()
    expect(tierOf(Number.NaN)).toBeUndefined()
  })

  test('percentOf：tokens/window 整百分比；窗口缺失/非正 undefined', () => {
    expect(percentOf(400_000, 1_000_000)).toBe(40)
    expect(percentOf(400_000, 0)).toBeUndefined()
    expect(percentOf(undefined, 1_000_000)).toBeUndefined()
  })

  test('seriesSinceCompact：取最后压缩点之后的尾部', () => {
    expect(seriesSinceCompact([1, 2, 3, 4], [])).toEqual([1, 2, 3, 4])
    expect(seriesSinceCompact([1, 2, 3, 4], [2])).toEqual([3, 4])
    expect(seriesSinceCompact([1, 2, 3, 4], [1, 3])).toEqual([4])
  })

  test('avgIncrementOf：近 5 轮平均增量；样本不足 undefined', () => {
    expect(avgIncrementOf([10, 20, 30], 1)).toBe(10)
    expect(avgIncrementOf([10], 1)).toBeUndefined()
    expect(avgIncrementOf([10, 20], ESTIMATE_MIN_DIFFS)).toBeUndefined()
    const long = [0, 10, 20, 30, 40, 50, 60, 70]
    expect(avgIncrementOf(long, 1)).toBe(10) // 只取最近 AVG_WINDOW_DIFFS 个增量
    expect(AVG_WINDOW_DIFFS).toBe(5)
  })

  test('estimateTurnsLeft：余量 ÷ 均增向下取整；样本不足/缺线 undefined', () => {
    expect(estimateTurnsLeft([10, 20, 30, 40], 100)).toBe(6) // (100-40)/10
    expect(estimateTurnsLeft([10, 20], 100)).toBeUndefined()
    expect(estimateTurnsLeft([10, 20, 30, 40], undefined)).toBeUndefined()
    expect(estimateTurnsLeft([10, 20, 30, 40], 40)).toBe(0)
  })

  test('fullWarningText / meterLineOf：四档文案', () => {
    expect(fullWarningText(87, 3)).toBe(
      '上下文快满了（87%）——预计还剩约 3 轮。建议先让 Claude 总结关键约束与结论。',
    )
    expect(fullWarningText(87, undefined)).toContain('上下文快满了（87%）——建议')
    expect(
      meterLineOf({ percent: 40, tokens: 400_000, window: 1_000_000, turnsLeft: undefined }),
    ).toBe('上下文 400k/1M（40%）')
    expect(meterLineOf({ percent: 40, turnsLeft: undefined })).toBe('上下文 40%')
    expect(meterLineOf({ percent: 62, turnsLeft: undefined })).toBe('[WARN] 上下文 62%')
    expect(meterLineOf({ percent: 75, turnsLeft: undefined })).toBe('[WARN] 上下文 75% · 建议交接')
    expect(meterLineOf({ percent: 87, tokens: 870_000, window: 1_000_000, turnsLeft: 3 })).toBe(
      '[WARN] 上下文 870k/1M（87%） · 预计还剩约 3 轮',
    )
    expect(
      meterLineOf({ percent: 87, tokens: 870_000, window: 1_000_000, turnsLeft: undefined }),
    ).toBe('[WARN] 上下文 870k/1M（87%） · 上下文将满')
    expect(
      meterLineOf({ percent: 40, turnsLeft: undefined, sid: 'a028e98e-4f2b-4c1d-9e3a-7b6f5d8c2a10' }),
    ).toBe('上下文 40% · a028e98e-4f2b-4c1d-9e3a-7b6f5d8c2a10')
    expect(
      meterLineOf({ percent: 75, turnsLeft: undefined, sid: 'a028e98e-4f2b-4c1d-9e3a-7b6f5d8c2a10' }),
    ).toBe('[WARN] 上下文 75% · 建议交接 · a028e98e-4f2b-4c1d-9e3a-7b6f5d8c2a10')
    expect(
      meterLineOf({
        percent: 87,
        tokens: 870_000,
        window: 1_000_000,
        turnsLeft: 3,
        sid: 'a028e98e-4f2b-4c1d-9e3a-7b6f5d8c2a10',
      }),
    ).toBe('[WARN] 上下文 870k/1M（87%） · 预计还剩约 3 轮 · a028e98e-4f2b-4c1d-9e3a-7b6f5d8c2a10')
  })
})

describe('session.measure 驱动水位状态行', () => {
  test('安全 / 软提示 / 交接 / 临终四档', async ($, on) => {
    const { statuses, sidRef } = wire(on)
    await $.session.measure(measure({ tokens: 400_000, window: DEFAULT_WINDOW_TOKENS }))
    expect(statuses.at(-1)).toBe(`上下文 400k/1M（40%）${sidOf(sidRef)}`)
    await $.session.measure(measure({ tokens: 650_000, window: DEFAULT_WINDOW_TOKENS }))
    expect(statuses.at(-1)).toBe(`[WARN] 上下文 650k/1M（65%）${sidOf(sidRef)}`)
    await $.session.measure(measure({ tokens: 750_000, window: DEFAULT_WINDOW_TOKENS }))
    expect(statuses.at(-1)).toBe(`[WARN] 上下文 750k/1M（75%） · 建议交接${sidOf(sidRef)}`)
    await $.session.measure(measure({ tokens: 900_000, window: DEFAULT_WINDOW_TOKENS }))
    expect(statuses.at(-1)).toBe(`[WARN] 上下文 900k/1M（90%） · 上下文将满${sidOf(sidRef)}`)
  })

  test('运行时 window / percent 忽略，固定按 1M 算', async ($, on) => {
    const { statuses, sidRef } = wire(on)
    await $.session.measure(measure({ tokens: 100_000, window: 200_000, percent: 50 }))
    expect(statuses.at(-1)).toBe(`上下文 100k/1M（10%）${sidOf(sidRef)}`)
    await $.session.measure(measure({ tokens: 400_000 }))
    expect(statuses.at(-1)).toBe(`上下文 400k/1M（40%）${sidOf(sidRef)}`)
  })

  test('85% 跨越一次 toast；同周期不重弹', async ($, on) => {
    const { statuses, toasts } = wire(on)
    await $.session.measure(measure({ tokens: 870_000, window: DEFAULT_WINDOW_TOKENS }))
    expect(toasts).toHaveLength(1)
    expect(toasts[0]).toContain('上下文快满了（87%）')
    await $.session.measure(measure({ tokens: 920_000, window: DEFAULT_WINDOW_TOKENS }))
    expect(toasts).toHaveLength(1)
    expect(statuses.every((s) => s !== undefined)).toBe(true) // 常亮语义：从不传 undefined 清行
  })

  test('回落超 10 个百分点后允许再警', async ($, on) => {
    const { toasts } = wire(on)
    await $.session.measure(measure({ tokens: 870_000, window: DEFAULT_WINDOW_TOKENS }))
    await $.session.measure(measure({ tokens: 750_000, window: DEFAULT_WINDOW_TOKENS })) // 回落 12
    await $.session.measure(measure({ tokens: 880_000, window: DEFAULT_WINDOW_TOKENS }))
    expect(toasts).toHaveLength(2)
    expect(FALLBACK_POINTS).toBe(10)
  })

  test('无水位数据保持上一已知状态，不清行不弹错', async ($, on) => {
    const { statuses, usageRef, sidRef } = wire(on)
    usageRef.value = usageAt(40)
    await $.turn.complete(TURN())
    await flush()
    expect(statuses.at(-1)).toBe(`上下文 400k/1M（40%）${sidOf(sidRef)}`)
    usageRef.value = {
      startedAt: 0,
      context: { window: DEFAULT_WINDOW_TOKENS },
      rateLimits: [],
      cost: { usd: 0 },
    } as SessionUsage
    await $.session.measure(measure({}))
    expect(statuses.at(-1)).toBe(`上下文 400k/1M（40%）${sidOf(sidRef)}`)
  })
})

describe('session.start 初始水位行', () => {
  test('新会话开局画 0%，首个 measure 覆盖为真实值', async ($, on) => {
    const { statuses, sidRef } = wire(on)
    await $.session.start(START)
    expect(statuses.at(-1)).toBe(`上下文 0/1M（0%）${sidOf(sidRef)}`)
    await $.session.measure(measure({ tokens: 400_000, window: DEFAULT_WINDOW_TOKENS }))
    expect(statuses.at(-1)).toBe(`上下文 400k/1M（40%）${sidOf(sidRef)}`)
  })

  test('进程带历史读数启动（--resume）：开局画真实值', async ($, on) => {
    const { statuses, usageRef, sidRef } = wire(on)
    usageRef.value = usageAt(40)
    await $.session.start(START)
    expect(statuses.at(-1)).toBe(`上下文 400k/1M（40%）${sidOf(sidRef)}`)
  })

  test('mod 重载且 usage 暂无读数：保持上一已知值，不回落 0', async ($, on) => {
    const { statuses, usageRef, sidRef } = wire(on)
    await $.session.measure(measure({ tokens: 400_000, window: DEFAULT_WINDOW_TOKENS }))
    expect(statuses.at(-1)).toBe(`上下文 400k/1M（40%）${sidOf(sidRef)}`)
    usageRef.value = {
      startedAt: 0,
      context: { window: DEFAULT_WINDOW_TOKENS },
      rateLimits: [],
      cost: { usd: 0 },
    } as SessionUsage
    await $.session.start(START)
    expect(statuses.at(-1)).toBe(`上下文 400k/1M（40%）${sidOf(sidRef)}`)
  })

  test('轮内 turn.step 即刷新，不等轮末', async ($, on) => {
    const { statuses, sidRef, stepUsage } = wire(on)
    await $.session.start(START)
    const readAll = async (s: ReturnType<typeof $.turn.step>) => {
      let r = await s.next()
      while (r.done !== true) r = await s.next()
    }
    stepUsage.value = {
      input_tokens: 300_000,
      output_tokens: 5,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
      model: 'm',
    }
    await readAll($.turn.step({ turnId: 't', index: 0, model: 'm', messageCount: 1 }))
    expect(statuses.at(-1)).toBe(`上下文 300k/1M（30%）${sidOf(sidRef)}`)
    stepUsage.value = {
      input_tokens: 500_000,
      output_tokens: 5,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
      model: 'm',
    }
    await readAll($.turn.step({ turnId: 't', index: 1, model: 'm', messageCount: 2 }))
    expect(statuses.at(-1)).toBe(`上下文 500k/1M（50%）${sidOf(sidRef)}`)
  })

  test('子代理 turn.step 追加状态行且不污染主会话水位；≥85% 弹子代理 toast', async ($, on) => {
    const { statuses, toasts, sidRef, stepUsage } = wire(on)
    await $.session.start(START)
    const readAll = async (s: ReturnType<typeof $.turn.step>) => {
      let r = await s.next()
      while (r.done !== true) r = await s.next()
    }
    stepUsage.value = {
      input_tokens: 650_000,
      output_tokens: 5,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
      model: 'm',
    }
    await readAll(
      $.turn.step({ turnId: 't', index: 0, model: 'm', messageCount: 1, agentId: 'agent-x' }),
    )
    await flush()
    expect(statuses.at(-1)).toBe(`上下文 0/1M（0%）${sidOf(sidRef)} · 子代理 agile:dev 65%`)
    expect(toasts).toHaveLength(0)

    stepUsage.value = {
      input_tokens: 900_000,
      output_tokens: 5,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
      model: 'm',
    }
    await readAll(
      $.turn.step({ turnId: 't', index: 1, model: 'm', messageCount: 2, agentId: 'agent-x' }),
    )
    await flush()
    expect(statuses.at(-1)).toBe(`上下文 0/1M（0%）${sidOf(sidRef)} · 子代理 agile:dev 90%`)
    expect(toasts).toHaveLength(1)
    expect(toasts[0]).toContain('子代理 agile:dev 上下文快满了（90%）')
  })

  test('无 UI 会话（status 抛错）：fail-open 不阻塞 session.start', async ($, on) => {
    const { uiFails } = wire(on)
    uiFails.on = true
    await expect($.session.start(START)).resolves.toBeDefined()
  })
})

describe('turn.complete 兜底与压缩周期', () => {
  test('turn.complete 用 usage() 兜底驱动状态行', async ($, on) => {
    const { statuses, usageRef, sidRef } = wire(on)
    usageRef.value = usageAt(40)
    await $.turn.complete(TURN())
    await flush()
    expect(statuses.at(-1)).toBe(`上下文 400k/1M（40%）${sidOf(sidRef)}`)
  })

  test('turn.complete 同样忽略运行时 window / percent，固定按 1M 算', async ($, on) => {
    const { statuses, usageRef, sidRef } = wire(on)
    usageRef.value = {
      startedAt: 0,
      context: { tokens: 100_000, window: 200_000, percent: 50 },
      rateLimits: [],
      cost: { usd: 0 },
    } as SessionUsage
    await $.turn.complete(TURN())
    await flush()
    expect(statuses.at(-1)).toBe(`上下文 100k/1M（10%）${sidOf(sidRef)}`)
  })

  test('session.compact 重置预警周期：压缩后再次越线可再警', async ($, on) => {
    const { toasts } = wire(on)
    await $.session.measure(measure({ tokens: 870_000, window: DEFAULT_WINDOW_TOKENS }))
    expect(toasts).toHaveLength(1)
    await $.session.compact(COMPACT)
    await $.session.measure(measure({ tokens: 880_000, window: DEFAULT_WINDOW_TOKENS }))
    expect(toasts).toHaveLength(2)
  })

  test('无 UI 会话（status/toast 抛错）：fail-open 不阻塞事件', async ($, on) => {
    const { uiFails } = wire(on)
    uiFails.on = true
    await expect(
      $.session.measure(measure({ tokens: 900_000, window: DEFAULT_WINDOW_TOKENS })),
    ).resolves.toBeDefined()
    await expect($.turn.complete(TURN())).resolves.toBeDefined()
  })

  test('observe 直通：turn.complete 返回 next 结果', async ($, on) => {
    wire(on)
    const result = await $.turn.complete(TURN())
    expect(result).toEqual({ text: '' })
  })
})
