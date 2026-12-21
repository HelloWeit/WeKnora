// 把实时 Embed Agent Chat SSE 事件流（含前端本地记录的用户消息）归一化成
// NormalizedEvent[]，交给 deriveTimeline 统一派生（design.md D3）。
//
// 人工审批的 D6 过滤规则（只关心 submit_demo_application）在这里落地：
// tool_approval_required 按 mcp_tool_name 过滤；tool_approval_resolved 本身不带
// 工具名，靠 pendingId 是否出现在前面被放行的 required 事件里来判断是否相关。
//
// 人工通过 ≠ 工具执行成功：tool_approval_resolved.approved===true 只代表人工决定，
// 之后 submit_demo_application 的真实执行结果（agent_stream_handler.go 里
// Success=false 时 response_type 会变成 "error"，但 Data 结构和 tool_result 完全
// 一样）另外通过一个独立的 approval_exec_failed 事件反映，对应 spec.md
// 「超时取消与工具失败不伪装成人工退回」里"审核已通过但执行失败"的分支。

import type { StreamResponse, ToolApprovalRequiredData, ToolApprovalResolvedData, ToolResultData } from '../types/sse'
import type { NormalizedEvent } from './types'
import { isGatedMcpTool } from './gatedTool'

export type SseLogEntry = { kind: 'user_message'; content: string } | { kind: 'sse'; response: StreamResponse }

export function normalizeSseLog(log: SseLogEntry[]): NormalizedEvent[] {
  const events: NormalizedEvent[] = []
  const openGatedPendingIds = new Set<string>()
  // Gated pendingIds the human has approved, whose tool execution outcome
  // hasn't been observed yet (removed once a tool_result/error settles it —
  // success confirms via the application_status MCP card, failure emits
  // approval_exec_failed). In this demo's scope only one is ever pending at a
  // time, so "settle the oldest outstanding one" is an unambiguous rule.
  const approvedUnsettledPendingIds: string[] = []
  let answerBuffer = ''

  const flushAnswer = () => {
    if (answerBuffer.trim()) {
      events.push({ kind: 'assistant_text', content: answerBuffer })
    }
    answerBuffer = ''
  }

  for (const entry of log) {
    if (entry.kind === 'user_message') {
      flushAnswer()
      events.push({ kind: 'user_message', content: entry.content })
      continue
    }

    const res = entry.response
    switch (res.response_type) {
      case 'answer': {
        answerBuffer += res.content || ''
        break
      }
      case 'complete': {
        flushAnswer()
        break
      }
      case 'tool_result':
      case 'error': {
        // Both response_types carry the same Data shape (agent_stream_handler.go
        // just switches response_type to "error" when Success=false) — handle
        // them together instead of silently dropping "error".
        const data = (res.data || {}) as ToolResultData
        if (data.success) {
          events.push({
            kind: 'tool_result',
            toolName: data.tool_name,
            success: true,
            contentItems: data.content_items,
            searchResults: data.results,
            grepResults: data.knowledge_results,
          })
          break
        }

        if (isGatedMcpTool(data.tool_name) && approvedUnsettledPendingIds.length > 0) {
          const pendingId = approvedUnsettledPendingIds.shift() as string
          events.push({ kind: 'approval_exec_failed', pendingId })
          break
        }

        // Failures for other tools (or a submit_demo_application failure with
        // no matching approved pendingId, e.g. the rejection path — already
        // covered by the authoritative tool_approval_resolved event) have no
        // defined card in this demo's scope — ignore rather than guess.
        break
      }
      case 'tool_approval_required': {
        const data = res.data as unknown as ToolApprovalRequiredData
        if (!data || !isGatedMcpTool(data.mcp_tool_name)) break
        openGatedPendingIds.add(data.pending_id)
        events.push({ kind: 'approval_required', pendingId: data.pending_id, mcpToolName: data.mcp_tool_name })
        break
      }
      case 'tool_approval_resolved': {
        const data = res.data as unknown as ToolApprovalResolvedData
        if (!data || !openGatedPendingIds.has(data.pending_id)) break
        events.push({
          kind: 'approval_resolved',
          pendingId: data.pending_id,
          approved: data.approved,
          reason: data.reason,
          timedOut: data.timed_out,
          canceled: data.canceled,
        })
        if (data.approved) approvedUnsettledPendingIds.push(data.pending_id)
        break
      }
      default:
        break
    }
  }

  flushAnswer()
  return events
}
