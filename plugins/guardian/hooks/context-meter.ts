import type { EngineInterface, On, PluginOptions } from 'claude-code'

// —— 上下文水位（guardian 的 context-meter mod；hooks.json modules 入口）——
//
// 与 guardian.mjs 的 Stop 钩子同属「上下文水位」这一面：这里负责常亮状态行与将满预警，
// 那里负责 70% 硬门强制交接。显示档位与拦截档位同一阶梯（60 软提示 / 70 交接 / 85 将满）。
//
// 只做两件事，全部 observe（next(e) 直通 + .catch fail-open + 全程 try/catch，零阻塞零 stderr）：
//   1. 水位常亮状态行：$.ui.status 本插件自有行。安全 `上下文 420k/1M（42%）· <完整 session_id>`、
//      软提示 `[WARN] 上下文 620k/1M（62%）· <完整 session_id>`、交接档 `[WARN] 上下文 720k/1M（72%）· 建议交接 · <完整 session_id>`、
//      临终 `[WARN] 上下文 870k/1M（87%）· 预计还剩约 5 轮`（估算样本不足改「上下文将满」）。
//      健康也常亮（undefined 才清行），数据缺失保持上一已知状态。
//      会话起点（session.start）先画一行：新会话 0/1M（0%），进程带 --resume 启动时
//      usage 有历史读数就画真实值；轮内每个请求完成（turn.step）即刷新，不等轮末。
//      即：打开会话就有，长轮次期间跟着涨，不是「发新消息才变」。
//      尾缀常驻完整会话 id，可直接对上目录名 .claude/logs/hook/sessions/<时间戳>-<完整session_id>/。
//   2. 85% 将满预警：跨越一次 toast，剩余轮数 = 压缩线余量 ÷ 近 5 轮平均增量向下取整；
//      回落超 10 个百分点或压缩后才允许再警。压缩本身不弹任何东西。
//   3. 子代理水位展示：turn.step 带 agentId 的步按 agent 记账（不影响主会话水位），
//      状态行追加 `· 子代理 <类型> <百分比>%`（≥60% 才显示），子代理 ≥85% 弹一次 toast；
//      真正给子代理注入提醒/拦截的是 guardian.mjs 的 subguard / subagent hook。
//
// 数据：session.measure 每轮推送为主驱动（免轮询），turn.complete 兜底；压缩点重置预警周期
// 并计入序列基线（水位监控常开、无独立开关）。
//
// 窗口固定按 1M 算（团队裁定，不读运行时上报的 window，也不看模型名后缀）；强制档的
// GUARDIAN_CONTEXT_WARN / HANDOFF 可被 hook 启动器注入覆盖，mod 读不到该注入，显示档只作趋势参考。
// 会话复位走事件首发对表（ensureSameSession）。

/** 软提示档阈值（与 guardian Stop 的 GUARDIAN_CONTEXT_WARN 默认对齐） */
export const WARN_PERCENT = 60

/** 交接档阈值（与 guardian Stop 的 GUARDIAN_CONTEXT_HANDOFF 默认对齐） */
export const HANDOFF_PERCENT = 70

/** 临终档阈值（压缩临近） */
export const CRITICAL_PERCENT = 85

/** 上下文窗口（tokens）固定按 1M 算：不读运行时上报的 window，也不看模型名后缀 */
export const DEFAULT_WINDOW_TOKENS = 1_000_000

/** turn.step 的 usage 形状（四项 token 计数 + 模型） */
type TurnUsageLike = {
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
  model: string
}

/** in + cache_r + cache_w ≈ 该请求的完整 prompt（上下文占用口径） */
function ctxOfUsage(usage: {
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

/** 预警周期回落迟滞（百分点）：从峰值回落超此值才允许再警 */
export const FALLBACK_POINTS = 10

/** 剩余轮数估算所需的最少增量样本（轮）；不足不给数字 */
export const ESTIMATE_MIN_DIFFS = 3

/** 参与平均增量计算的最近增量数（近 5 轮） */
export const AVG_WINDOW_DIFFS = 5

/** 水位档位 */
export type WaterTier = 'safe' | 'warn' | 'handoff' | 'critical'

/** 数值防御窄化（事件字段运行时形状不作保证） */
function numOf(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

/** tokens 缩写：10000 → 10k、1234 → 1.2k、2_000_000 → 2M */
export function fmtTokens(v: unknown): string {
  const n = Number(v)
  if (!Number.isFinite(n)) return '0'
  const abs = Math.abs(n)
  if (abs >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`
  if (abs >= 1e3) {
    const k = n / 1e3
    return `${k >= 100 ? String(Math.round(k)) : k.toFixed(1).replace(/\.0$/, '')}k`
  }
  return String(Math.round(n))
}

/** 水位档位判定；非法输入 undefined（调用方按无数据处理，不猜档） */
export function tierOf(percent: unknown): WaterTier | undefined {
  const p = numOf(percent)
  if (p === undefined) return undefined
  if (p >= CRITICAL_PERCENT) return 'critical'
  if (p >= HANDOFF_PERCENT) return 'handoff'
  if (p >= WARN_PERCENT) return 'warn'
  return 'safe'
}

/** tokens/window 推算整百分比；窗口缺失或非正 undefined（不猜） */
export function percentOf(tokens: unknown, window: unknown): number | undefined {
  const t = numOf(tokens)
  const w = numOf(window)
  if (t === undefined || w === undefined || w <= 0) return undefined
  return Math.round((t / w) * 100)
}

/** 压缩后新基线的读数序列：最后一个压缩点之后的尾部（估算口径） */
export function seriesSinceCompact(
  series: readonly number[],
  marks: readonly number[],
): readonly number[] {
  const last = marks.length > 0 ? (marks[marks.length - 1] ?? 0) : 0
  return series.slice(last)
}

/** 近 5 轮平均增量（相邻读数差均值）；样本少于 minDiffs 返回 undefined */
export function avgIncrementOf(series: readonly number[], minDiffs: number): number | undefined {
  const diffs: number[] = []
  for (let i = 1; i < series.length; i++) {
    const a = series[i - 1]
    const b = series[i]
    if (a === undefined || b === undefined) continue
    diffs.push(b - a)
  }
  const recent = diffs.slice(-AVG_WINDOW_DIFFS)
  if (recent.length < minDiffs) return undefined
  const avg = recent.reduce((acc, d) => acc + d, 0) / recent.length
  return Number.isFinite(avg) ? avg : undefined
}

/** 预计剩余轮数 =（压缩线余量 ÷ 近 5 轮平均增量）向下取整；样本不足/增量非正/缺线 undefined */
export function estimateTurnsLeft(
  series: readonly number[],
  line: number | undefined,
): number | undefined {
  const inc = avgIncrementOf(series, ESTIMATE_MIN_DIFFS)
  if (inc === undefined || inc <= 0) return undefined
  const now = series.length > 0 ? (series[series.length - 1] ?? undefined) : undefined
  if (now === undefined || line === undefined) return undefined
  const remaining = line - now
  if (remaining <= 0) return 0
  return Math.floor(remaining / inc)
}

/** 将满预警文案（引擎默认 4 秒自动消失；每激活周期至多一次） */
export function fullWarningText(percent: number, turnsLeft: number | undefined): string {
  const pct = Math.round(percent)
  const left = turnsLeft !== undefined ? `预计还剩约 ${turnsLeft} 轮。` : ''
  return `上下文快满了（${pct}%）——${left}建议先让 Claude 总结关键约束与结论。`
}

/**
 * 状态行文案：安全 `上下文 420k/1M（42%）· <完整 session_id>`、软提示与交接档加 `[WARN]` 前缀（status 样式属性 d.ts 未提供，
 * 文案徽章兜底）、交接档追加「建议交接」、临终 `[WARN] 上下文 870k/1M（87%） · 预计还剩约 5 轮`（无估算改「上下文将满」）。
 * token 读数缺失时退回纯百分比 `上下文 42%`。尾缀常驻完整会话 id（用户定位会话流水用）。
 */
export function meterLineOf(input: {
  percent: number
  tokens?: number | undefined
  window?: number | undefined
  turnsLeft: number | undefined
  sid?: string | undefined
}): string {
  const pct = Math.round(input.percent)
  const tier = tierOf(pct)
  const sizePart =
    input.tokens !== undefined && input.window !== undefined && input.window > 0
      ? `${fmtTokens(input.tokens)}/${fmtTokens(input.window)}（${pct}%）`
      : `${pct}%`
  const sidPart = input.sid ? ` · ${input.sid}` : ''
  if (tier === 'critical') {
    return (
      (input.turnsLeft !== undefined
        ? `[WARN] 上下文 ${sizePart} · 预计还剩约 ${input.turnsLeft} 轮`
        : `[WARN] 上下文 ${sizePart} · 上下文将满`) + sidPart
    )
  }
  if (tier === 'handoff') return `[WARN] 上下文 ${sizePart} · 建议交接${sidPart}`
  if (tier === 'warn') return `[WARN] 上下文 ${sizePart}${sidPart}`
  return `上下文 ${sizePart}${sidPart}`
}

// —— 模块级状态（会话级；会话切换对表清零）——

type ContextMeterStore = {
  /** 已对表的会话 id（undefined = 尚未见过事件；变化即会话切换信号） */
  knownSid: string | undefined
  /** 逐轮上下文读数（含 cache；估算压缩后新基线的序列） */
  turnTokens: number[]
  /** 压缩点（=压缩时刻的序列长度；估算取最后压缩点之后） */
  compactMarks: number[]
  /** 最近已知水位（数据缺失保持上一已知） */
  lastPercent: number | undefined
  /** 最近已知上下文占用（tokens） */
  lastTokens: number | undefined
  /** 压缩线缓存（summary 口径 autoCompactThreshold；缺失按 1M 兜底） */
  compactLine: number | undefined
  /** 85% 预警：本激活周期已弹 */
  warned: boolean
  /** 周期内峰值（回落超 FALLBACK_POINTS 判据） */
  warnPeak: number
  /** 子代理水位（按 agentId 记最近一次响应 ctx；状态行只展示最超警戒线的那一个） */
  subagents: Map<string, { percent: number; tokens: number; warned: boolean }>
  /** agentId → 子代理类型（来自 $.agent.list()，拿不到时退回 id 前 8 位） */
  agentTypes: Map<string, string>
}

const CONTEXT_METER_STORE = Symbol.for('guardian.context-meter.store')

const S = ((globalThis as { [CONTEXT_METER_STORE]?: ContextMeterStore })[CONTEXT_METER_STORE] ??= ((
  globalThis as { [CONTEXT_METER_STORE]?: ContextMeterStore }
)[CONTEXT_METER_STORE] = {
  knownSid: undefined,
  turnTokens: [],
  compactMarks: [],
  lastPercent: undefined,
  lastTokens: undefined,
  compactLine: undefined,
  warned: false,
  warnPeak: 0,
  subagents: new Map(),
  agentTypes: new Map(),
}) as ContextMeterStore)

function resetSessionState(): void {
  S.turnTokens.length = 0
  S.compactMarks.length = 0
  S.lastPercent = undefined
  S.lastTokens = undefined
  S.compactLine = undefined
  S.warned = false
  S.warnPeak = 0
  S.subagents.clear()
  S.agentTypes.clear()
}

/** 子代理状态行尾缀：取最超阈值的子代理（≥WARN）展示，未到阈值不显示。 */
function subagentSuffix(): string {
  let worst: { id: string; percent: number } | undefined
  for (const [id, v] of S.subagents) {
    if (v.percent >= WARN_PERCENT && (!worst || v.percent > worst.percent)) {
      worst = { id, percent: v.percent }
    }
  }
  if (!worst) return ''
  const label = S.agentTypes.get(worst.id) || worst.id.slice(0, 8)
  return ` · 子代理 ${label} ${Math.round(worst.percent)}%`
}

/** 记一次子代理的末次响应 ctx 并刷新水位展示（不阻塞事件链；记录数上限 32 防无限增长）。 */
function applySubagentUsage($: EngineInterface, agentId: string, tokens: number): void {
  try {
    const pct = percentOf(tokens, DEFAULT_WINDOW_TOKENS)
    if (pct === undefined) return
    const prev = S.subagents.get(agentId)
    S.subagents.set(agentId, {
      percent: pct,
      tokens,
      warned: prev?.warned ?? false,
    })
    if (S.subagents.size > 32) {
      const oldest = S.subagents.keys().next().value
      if (oldest !== undefined && oldest !== agentId) S.subagents.delete(oldest)
    }
    if (!S.agentTypes.has(agentId)) {
      S.agentTypes.set(agentId, '')
      try {
        void $.agent
          .list()
          .then((list) => {
            const hit = list.find((a) => a && a.id === agentId)
            if (hit?.type) S.agentTypes.set(agentId, String(hit.type))
            applyWaterState($)
          })
          .catch(() => {})
      } catch {
        // 静默红线：agent.list 不可用保持 id 缩写
      }
    }
    applyWaterState($)
  } catch {
    // 静默红线
  }
}

/**
 * 会话切换对表：对表 $.session.id()，与已知不同（新会话 / /clear）→ 先清零会话级状态。
 * 每会话只注册一次 session.start 场景由事件首发对表兜底，语义等价且测试可驱动。
 * sid 拿不到（空串，瞬态失败）按同会话处理——宁可不清不可误清（静默红线）。
 */
async function ensureSameSession($: EngineInterface): Promise<void> {
  const sid = await $.session.id().catch(() => '')
  if (sid === '') return
  if (S.knownSid !== undefined && sid !== S.knownSid) resetSessionState()
  S.knownSid = sid
}

/**
 * 水位状态行 + 将满预警的唯一入口（measure / turn 两条驱动路共用）：
 * 档位推进（回落迟滞）→ 状态行常亮（undefined 才清行，健康也常亮）→ 85% 跨越一次 toast。
 * 无已知水位（数据缺失）保持上一状态直接返回——不弹错不阻塞。
 */
function applyWaterState($: EngineInterface): void {
  try {
    const pct = S.lastPercent
    if (pct === undefined || !Number.isFinite(pct)) return
    if (S.warned) {
      if (pct < S.warnPeak - FALLBACK_POINTS) {
        S.warned = false // 回落超 10 点：激活周期重置，允许再警
        S.warnPeak = pct
      } else {
        S.warnPeak = Math.max(S.warnPeak, pct)
      }
    }
    const tier = tierOf(pct)
    const series = seriesSinceCompact(S.turnTokens, S.compactMarks)
    const turnsLeft =
      tier === 'critical'
        ? estimateTurnsLeft(series, S.compactLine ?? DEFAULT_WINDOW_TOKENS)
        : undefined
    $.ui.status(
      meterLineOf({
        percent: pct,
        tokens: S.lastTokens,
        window: DEFAULT_WINDOW_TOKENS,
        turnsLeft,
        sid: S.knownSid,
      }) + subagentSuffix(),
    )
    if (tier === 'critical' && !S.warned) {
      S.warned = true
      S.warnPeak = pct
      $.ui.toast(fullWarningText(pct, turnsLeft))
    }
    for (const [id, v] of S.subagents) {
      if (v.percent >= CRITICAL_PERCENT && !v.warned) {
        v.warned = true
        const label = S.agentTypes.get(id) || id.slice(0, 8)
        $.ui.toast(`子代理 ${label} 上下文快满了（${Math.round(v.percent)}%）——建议收尾。`)
      }
    }
  } catch {
    // 静默红线
  }
}

/** session.measure 载荷 → 水位状态（免轮询主驱动；不碰逐轮序列——序列归 turn.complete） */
function applyMeasure($: EngineInterface, e: unknown): void {
  try {
    const ctx = (e as { context?: unknown }).context
    if (ctx === null || typeof ctx !== 'object') return
    const x = ctx as { tokens?: unknown }
    const tokens = numOf(x.tokens)
    if (tokens !== undefined && tokens >= 0) S.lastTokens = tokens
    const pct = tokens !== undefined ? percentOf(tokens, DEFAULT_WINDOW_TOKENS) : undefined
    if (pct !== undefined) S.lastPercent = pct
    applyWaterState($)
  } catch {
    // 静默红线
  }
}

/** 压缩线刷新（summary 口径本地估算不发包）：autoCompactThreshold 严格对齐，缺失按窗口兜底 */
async function refreshCompactLine($: EngineInterface): Promise<void> {
  try {
    const u = await $.session.usage({ breakdown: 'summary' }).catch(() => undefined)
    const bd = (u as { context?: { breakdown?: { autoCompactThreshold?: unknown } } | undefined })
      ?.context?.breakdown
    const line = numOf(bd?.autoCompactThreshold)
    if (line !== undefined && line > 0) S.compactLine = line
  } catch {
    // 静默：拿不到按窗口兜底（估算只在 critical 档用到）
  }
}

/**
 * turn.complete 兜底驱动（fire-and-forget，不占事件链延迟）：
 * usage() 取主口径读数 → 逐轮序列入账 → 压缩线刷新 → 水位推进。
 * usage 拿不到（瞬态失败）保持上一状态静默返回。
 */
async function refreshAfterTurn($: EngineInterface): Promise<void> {
  try {
    await ensureSameSession($)
    const u = await $.session.usage().catch(() => undefined)
    if (u === null || typeof u !== 'object') return
    const ctx = (u as { context?: unknown }).context
    if (ctx === null || typeof ctx !== 'object') return
    const x = ctx as { tokens?: unknown }
    const tokens = numOf(x.tokens)
    if (tokens !== undefined && tokens >= 0) {
      S.lastTokens = tokens
      const pct = percentOf(tokens, DEFAULT_WINDOW_TOKENS)
      if (pct !== undefined) S.lastPercent = pct
      S.turnTokens.push(tokens)
    }
    void refreshCompactLine($)
    applyWaterState($)
  } catch {
    // 静默红线：单轮仪表更新失败不阻塞会话
  }
}

/** 压缩时刻：档位/预警周期重置 + 曲线压缩点（压缩本身不弹任何东西） */
function applyCompact(): void {
  S.compactMarks.push(S.turnTokens.length)
  S.warned = false
  S.warnPeak = S.lastPercent ?? 0
}

/**
 * 注册上下文水位的 hook：全部 observe——next(e) 直通、.catch fail-open、全程 try/catch 静默；
 * 会话起点由 matcher-ful session.start 画初始行（新会话 0%，resume 有读数画真实值），
 * 会话复位走事件首发对表（ensureSameSession）；turn.step 轮内实时推进，
 * turn.complete / session.measure 兜底，session.compact 处理压缩点。
 */
export function register(on: On, _options: PluginOptions | undefined) {
  // 会话起点：先画一行初始水位。引擎在首个请求前没有 tokens 读数（usage() 缺失字段不补 0）——
  // 新会话按 0 画（尚未产生请求），进程带 --resume 启动时 usage 有历史读数就画真实值；
  // 首个 measure / turn 到达后覆盖。matcher-ful 声明（cwd 是 SessionStartInput 必有字段）。
  on('session.start', { cwd: /.*/ }, async ($, e, next) => {
    const result = await next(e)
    try {
      await ensureSameSession($)
      const u = await $.session.usage().catch(() => undefined)
      const tokens = numOf(u?.context.tokens)
      if (tokens !== undefined) {
        S.lastTokens = tokens
        S.lastPercent = percentOf(tokens, DEFAULT_WINDOW_TOKENS)
      } else if (S.lastPercent === undefined) {
        // 新会话、首个请求前引擎没有读数：按 0 画。已有上一已知读数（mod 重载）则保持，不回落 0。
        S.lastTokens = 0
        S.lastPercent = 0
      }
      applyWaterState($)
    } catch {
      // 静默红线：开局画行失败不阻塞会话
    }
    return result
  }).catch(async (_$, _e, next) => next(_e))

  // 轮内实时水位：每个请求完成即按该响应 usage 推进——in+cache_r+cache_w ≈ 当前上下文，
  // 长轮次期间状态行也跟着涨，不必等 turn.complete。子代理步（带 agentId）不计。
  on('turn.step', { turnId: /.*/ }, async function* ($, e, next) {
    const result = yield* next(e)
    try {
      await ensureSameSession($)
      const usage = (result as { usage?: TurnUsageLike | null } | undefined)?.usage
      if (usage !== null && usage !== undefined && typeof usage.input_tokens === 'number') {
        const ctx = ctxOfUsage(usage)
        if (e.agentId === undefined) {
          S.lastTokens = ctx
          const pct = percentOf(ctx, DEFAULT_WINDOW_TOKENS)
          if (pct !== undefined) S.lastPercent = pct
          applyWaterState($)
        } else {
          applySubagentUsage($, String(e.agentId), ctx)
        }
      }
    } catch {
      // 静默红线：单步推进失败不阻塞流
    }
    return result
  }).catch(async function* (_$, _e, next) {
    return yield* next(_e)
  })

  // 轮次收尾兜底：measure 缺席的老运行时/丢推的轮次照常走表（fire-and-forget）。
  // 子代理轮（带 agentId）不计——「水位」按主循环会话口径。
  on('turn.complete', { turnId: /.*/ }, async ($, e, next) => {
    const result = await next(e)
    try {
      if (e.agentId === undefined) void refreshAfterTurn($)
    } catch {
      // 静默红线
    }
    return result
  }).catch(async (_$, _e, next) => next(_e))

  // 免轮询主驱动：session.measure 每轮后 + 额度变化时推送（载荷 = usage() 同款 + changed）。
  on('session.measure', { changed: [/./] }, async ($, e, next) => {
    const result = await next(e)
    try {
      await ensureSameSession($)
      applyMeasure($, e)
    } catch {
      // 静默红线
    }
    return result
  }).catch(async (_$, _e, next) => next(_e))

  // 压缩时刻：档位/预警周期重置 + 序列压缩点（压缩本身不弹任何东西）。observe 直通。
  on('session.compact', { trigger: /.*/ }, async ($, e, next) => {
    const result = await next(e)
    try {
      await ensureSameSession($)
      applyCompact()
    } catch {
      // 静默红线
    }
    return result
  }).catch(async (_$, _e, next) => next(_e))
}
