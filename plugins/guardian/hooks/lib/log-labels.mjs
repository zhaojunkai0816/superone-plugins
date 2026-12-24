// log-labels.mjs —— hook 流水的字段归一化与中文摘要（写入端与查看器共用）。
//
// 字段命名统一为全称 snake_case（timestamp / session_id / file_path / failure_count …）；
// normalizeEntry 把历史短字段与 host CLI 的短字段映射到全称，describeEvent 生成一句中文 summary。
// 新增 hook 或 action 时在这里补标签，写入端与查看器自动同步。

/** action 短标签（`<hook>/<action>` → 中文），查看器与文档共用。 */
export const ACTION_LABELS = {
  'write-guard/handoff-write': '写入交接文件',
  'write-guard/concurrent-deny': '并发写冲突拦截',
  'write-guard/concurrent-remind': '并发写冲突提醒',
  'write-guard/concurrent-activity-remind': '并发活动提醒',
  'workspace-lease/lease-acquired': '取得工作空间租约',
  'workspace-lease/lease-renewed': '续租',
  'workspace-lease/lease-takeover': '接管过期租约',
  'workspace-lease/lease-conflict': '工作空间租约冲突',
  'loop-sentinel/count': '失败计数',
  'loop-sentinel/warn': '连续失败提醒',
  'loop-sentinel/clear': '成功清零失败计数',
  'error-triage/triage': '失败原因分类',
  'file-changes/add': '记录改动文件',
  'guardian/reset': '人工介入重置',
  'adapter/event-mismatch': '事件不匹配已丢弃',
  'handoff-guard/handoff-resume': '接手指路',
  'handoff-guard/block': '拦截自动压缩',
  'handoff-guard/release-overflow': '溢出恢复放行',
  'context-meter/observe': '上下文水位观测',
  'context-meter/warn': '上下文水位提醒',
  'context-meter/handoff': '强制交接',
  'context-meter/handoff-hold': '已有交接放行',
  'context-meter/no-usage': '读不到上下文用量',
  'subagent-context/observe': '子代理上下文水位观测',
  'subagent-context/warn': '子代理上下文水位提醒',
  'subagent-context/converge': '子代理上下文收敛提醒',
  'subagent-context/critical': '子代理上下文临界提醒',
  'subagent-context/deny': '子代理临界档拒绝扩展工具',
  'subagent-context/stop-block': '子代理收尾拦截',
  'subagent-context/stop-allow': '子代理收尾放行',
  'lint-post/pass': '检查通过',
  'lint-post/red': '检查发现问题',
  'lint-post/warn': '检查只有警告',
  'lint-post/block': '检查拦截',
  'lint-post/infra': '检查引擎异常',
  'lint-stop/pass': '检查通过',
  'lint-stop/red': '检查发现问题',
  'lint-stop/warn': '检查只有警告',
  'lint-stop/block': '检查拦截',
  'lint-stop/infra': '检查引擎异常',
  'commit-gate/pass': '提交门通过',
  'commit-gate/remind': '提交门提醒',
  'commit-gate/deny': '提交门拦截',
  'commit-gate/infra': '提交门引擎异常',
  'test-signal/signal': '测试结果信号',
}

/**
 * 取第一个非空值（兼容 0 与空串）。
 * @param {...unknown} values 候选值。
 * @returns {unknown} 首个非 undefined/null 的值。
 */
function pick(...values) {
  return values.find((value) => value !== undefined && value !== null)
}

/**
 * 把历史短字段与 host CLI 短字段映射为统一全称字段。
 * @param {object} entry 原始日志条目。
 * @returns {object} 归一化条目（保留未识别字段）。
 */
export function normalizeEntry(entry) {
  const out = { ...entry }
  out.timestamp = pick(entry.timestamp, entry.ts)
  out.session_id = pick(entry.session_id, entry.sid)
  out.file_path = pick(entry.file_path, entry.file)
  out.reason = entry.reason
  out.error_source = pick(entry.error_source, entry.where)
  out.error_message = pick(entry.error_message, entry.error)

  switch (entry.hook) {
    case 'workspace-lease':
      out.workspace_key = pick(entry.workspace_key, entry.key)
      out.lease_fence = pick(entry.lease_fence, entry.fence)
      break
    case 'loop-sentinel':
      out.failure_signature = pick(entry.failure_signature, entry.sig)
      out.failure_count = pick(entry.failure_count, entry.count)
      out.cleared_signature_count = pick(entry.cleared_signature_count, entry.cleared)
      if (entry.failure_command === undefined && typeof out.failure_signature === 'string') {
        const [command, error] = out.failure_signature.split(' → ')
        out.failure_command = command
        out.failure_error = error
      }
      break
    case 'error-triage':
      out.failure_cause = pick(entry.failure_cause, entry.cause)
      out.failure_count = pick(entry.failure_count, entry.count)
      break
    case 'file-changes':
      out.added_file_count = pick(entry.added_file_count, entry.added)
      out.total_changed_files = pick(entry.total_changed_files, entry.total)
      break
    case 'guardian':
      out.failure_signature_count = pick(entry.failure_signature_count, entry.sigs)
      break
    case 'adapter':
      out.subcommand = pick(entry.subcommand, entry.mode)
      out.received_event = pick(entry.received_event, entry.event)
      break
    case 'handoff-guard':
      out.handoff_file = pick(entry.handoff_file, entry.file)
      out.handoff_from_session_id = pick(entry.handoff_from_session_id, entry.handoffFrom)
      out.active_handoff_count = entry.active_handoff_count
      break
    case 'context-meter':
      out.context_percent = pick(entry.context_percent, entry.pct)
      out.context_tokens = pick(entry.context_tokens, entry.tokens)
      out.context_window_tokens = pick(entry.context_window_tokens, entry.window)
      out.context_window_source = pick(entry.context_window_source, entry.windowSource)
      break
    case 'subagent-context':
      out.agent_id = pick(entry.agent_id, entry.agentId)
      out.agent_type = pick(entry.agent_type, entry.agentType)
      out.context_percent = pick(entry.context_percent, entry.pct)
      out.context_tokens = pick(entry.context_tokens, entry.tokens)
      out.context_window_tokens = pick(entry.context_window_tokens, entry.window)
      out.context_window_source = pick(entry.context_window_source, entry.windowSource)
      break
    case 'test-signal':
      out.test_runner = pick(entry.test_runner, entry.runner)
      out.passed_test_count = pick(entry.passed_test_count, entry.passed)
      out.failed_test_count = pick(entry.failed_test_count, entry.failed)
      out.test_command = pick(entry.test_command, entry.command)
      break
    default:
      if (entry.hook?.startsWith('lint-')) {
        out.error_count = pick(entry.error_count, entry.red)
        out.warning_count = pick(entry.warning_count, entry.warn)
        out.rule_ids = pick(entry.rule_ids, entry.rules)
      } else if (entry.hook === 'commit-gate') {
        out.command = pick(entry.command, entry.cmd)
        out.error_count = pick(entry.error_count, entry.red)
        out.warning_count = pick(entry.warning_count, entry.warn)
        out.rule_ids = pick(entry.rule_ids, entry.rules)
      }
  }
  return out
}

/**
 * 生成一句中文摘要（写入时落 summary，查看器对旧记录现算）。
 * @param {object} entry 原始或归一化条目。
 * @returns {string} 中文摘要；未识别的组合返回空串。
 */
export function describeEvent(entry) {
  const e = normalizeEntry(entry)
  const action = String(e.action ?? '')
  const count = (value) => (value === undefined || value === null ? '?' : String(value))
  const text = (value) => String(value ?? '').trim()

  switch (e.hook) {
    case 'workspace-lease':
      return `工作空间 ${text(e.workspace_key)}：${ACTION_LABELS[`workspace-lease/${action}`] || action}（fence ${count(e.lease_fence)}）`
    case 'loop-sentinel':
      if (action === 'clear') return `成功清零 ${count(e.cleared_signature_count)} 组失败签名`
      if (action === 'warn')
        return `连续失败 ${count(e.failure_count)} 次，提醒：${text(e.failure_command)} → ${text(e.failure_error)}`
      return `失败第 ${count(e.failure_count)} 次：${text(e.failure_command) || text(e.failure_signature)} → ${text(e.failure_error)}`
    case 'error-triage':
      return `失败原因：${text(e.failure_cause)}（第 ${count(e.failure_count)} 次）`
    case 'file-changes':
      return `记录 ${count(e.added_file_count)} 个改动文件，累计 ${count(e.total_changed_files)} 个`
    case 'guardian':
      return `人工介入重置：失败签名 ${count(e.failure_signature_count)} 组`
    case 'adapter':
      return `事件不匹配：收到 ${text(e.received_event)}，子命令 ${text(e.subcommand)}（已丢弃）`
    case 'handoff-guard':
      if (action === 'handoff-resume')
        return `发现交接文件 ${text(e.handoff_file)}（来自会话 ${text(e.handoff_from_session_id)}），本会话接手`
      if (action === 'block') return '拦截自动压缩：要求先写交接文件'
      if (action === 'release-overflow') return '上下文接近上限，放行本次压缩'
      return ''
    case 'context-meter':
      if (action === 'no-usage') return '读不到上下文用量，跳过'
      if (action === 'warn') return `上下文水位提醒：${count(e.context_percent)}%`
      if (action === 'handoff') return `强制交接：上下文 ${count(e.context_percent)}%，要求先写交接`
      if (action === 'handoff-hold') return `上下文 ${count(e.context_percent)}%，已有交接，放行`
      return `上下文 ${count(e.context_percent)}%（${count(e.context_tokens)}/${count(e.context_window_tokens)} tokens，窗口来源 ${text(e.context_window_source)}）`
    case 'subagent-context': {
      const who = text(e.agent_type) || text(e.agent_id)
      if (action === 'deny')
        return `子代理 ${who} 上下文 ${count(e.context_percent)}%，拒绝扩展工具 ${text(e.tool_name)}`
      if (action === 'warn') return `子代理 ${who} 上下文水位提醒：${count(e.context_percent)}%`
      if (action === 'converge')
        return `子代理 ${who} 上下文 ${count(e.context_percent)}%，要求收敛收尾`
      if (action === 'critical')
        return `子代理 ${who} 上下文 ${count(e.context_percent)}%，临界收尾提醒`
      if (action === 'stop-block')
        return `子代理 ${who} 上下文 ${count(e.context_percent)}%，收尾拦截：要求结构化答复`
      if (action === 'stop-allow')
        return `子代理 ${who} 上下文 ${count(e.context_percent)}%，收尾放行`
      return `子代理 ${who} 上下文 ${count(e.context_percent)}%（${count(e.context_tokens)}/${count(e.context_window_tokens)} tokens，窗口来源 ${text(e.context_window_source)}）`
    }
    case 'test-signal':
      return `测试结果：${text(e.test_runner)}，通过 ${count(e.passed_test_count)} / 失败 ${count(e.failed_test_count)}`
    default:
      if (e.hook?.startsWith('lint-')) {
        const label = ACTION_LABELS[`${e.hook}/${action}`] || action
        if (action === 'infra') return `检查引擎异常：${text(e.reason)}`
        return `${label}：${text(e.file_path)}（错误 ${count(e.error_count)}，警告 ${count(e.warning_count)}）`
      }
      if (e.hook === 'commit-gate') {
        return `${ACTION_LABELS[`commit-gate/${action}`] || action}：${text(e.command)}${e.reason ? `（${text(e.reason)}）` : ''}`
      }
      return ''
  }
}

/**
 * 取 action 的中文短标签。
 * @param {object} entry 日志条目。
 * @returns {string} 中文标签；未知组合返回 action 原文。
 */
export function actionLabel(entry) {
  return ACTION_LABELS[`${entry.hook}/${entry.action}`] || String(entry.action ?? '')
}
