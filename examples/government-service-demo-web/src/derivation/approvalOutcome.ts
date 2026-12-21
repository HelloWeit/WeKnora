// 历史回放时，从已完成轮次的 submit_demo_application ToolCall.Result 反推审批终态。
//
// ⚠️ 判断调用（未被 design.md 精确钉死，见交付报告）：design.md D6 明确要求实时路径
// 只信 tool_approval_resolved 的结构化字段（approved/timed_out/canceled/reason），
// 不得凭 ToolResult.Success=false 推断退回。但 Embed 历史消息接口的 agent_steps 里
// 并不单独持久化 tool_approval_required/resolved 事件——只有每个工具调用的
// ToolCall{Result:{success,error}}（源码见 internal/agent/tools/mcp_tool.go、
// internal/agent/approval/gate.go）。已完成轮次要重建"明确拒绝/超时/取消"状态
// （spec.md「页面刷新状态恢复」Scenario 明确要求），只能依赖 gate.go 里两个
// 固定的技术字符串字面量：
//   - decision.Reason == "approval timeout"  (gate.go:407, TimedOut=true)
//   - decision.Reason == "request canceled"  (gate.go:413, ContextCanceled=true)
// 这两个是后端写死的技术标识，不是模型自然语言，因此把它们当结构化信号使用符合
// D3 的精神；除此之外的 Success=false 情形（用户自定义拒绝理由，或
// mcp_tool.go 里 "tool execution rejected by user" 默认值）在这个 Mock MCP 的
// submit_demo_application 实现里只可能来自人工拒绝——server.py 的
// submit_demo_application 没有任何会返回失败的分支，因此“真正的工具执行失败”
// 在当前演示范围内实际不会发生，兜底判定为 exec_failed 只是防御性分类。
// 如果未来 Mock MCP 增加了真实的失败分支，这里的兜底顺序需要重新评估。

import type { ApprovalOutcome } from './types'

const TIMEOUT_REASON = 'approval timeout'
const CANCELED_REASON = 'request canceled'

export function deriveApprovalOutcomeFromToolResult(args: {
  success: boolean
  error?: string
}): { outcome: ApprovalOutcome; reason?: string } {
  if (args.success) {
    return { outcome: 'approved' }
  }
  const error = (args.error || '').trim()
  if (error === TIMEOUT_REASON) {
    return { outcome: 'timed_out', reason: error }
  }
  if (error === CANCELED_REASON) {
    return { outcome: 'canceled', reason: error }
  }
  if (error) {
    // Explicit rejection (custom reason) or the default
    // "tool execution rejected by user" — see judgment-call note above.
    return { outcome: 'rejected', reason: error }
  }
  return { outcome: 'exec_failed' }
}
