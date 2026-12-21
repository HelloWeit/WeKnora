// 把 Embed 历史消息接口返回的消息数组归一化成 NormalizedEvent[]（design.md D10），
// 交给与实时路径相同的 deriveTimeline。已完成轮次里 submit_demo_application 的
// 拒绝/超时/取消，用 approvalOutcome.ts 里明确记录为判断调用的启发式规则反推。

import type { HistoryMessage } from '../types/history'
import { isUnrecoverablePendingMessage } from '../types/history'
import { deriveApprovalOutcomeFromToolResult } from './approvalOutcome'
import { isGatedMcpTool } from './gatedTool'
import type { NormalizedEvent } from './types'

export function normalizeHistoryMessages(messages: HistoryMessage[]): NormalizedEvent[] {
  const events: NormalizedEvent[] = []

  for (const msg of messages) {
    if (msg.role === 'user') {
      if (msg.content?.trim()) events.push({ kind: 'user_message', content: msg.content })
      continue
    }

    if (msg.role !== 'assistant') continue

    if (!msg.is_completed || isUnrecoverablePendingMessage(msg)) {
      events.push({ kind: 'pending_unrecoverable' })
      continue
    }

    if (msg.content?.trim()) {
      events.push({ kind: 'assistant_text', content: msg.content })
    }

    for (const step of msg.agent_steps || []) {
      for (const call of step.tool_calls || []) {
        if (!call.result) continue

        if (isGatedMcpTool(call.name) && !call.result.success) {
          const { outcome, reason } = deriveApprovalOutcomeFromToolResult({
            success: false,
            error: call.result.error,
          })
          const pendingId = `history-${call.id}`
          if (outcome === 'exec_failed') {
            // Distinct from rejected/timed_out/canceled — the human approved,
            // the tool itself failed. Must NOT collapse to approved:false here,
            // or deriveTimeline would render it as a rejection.
            events.push({ kind: 'approval_exec_failed', pendingId })
          } else {
            events.push({
              kind: 'approval_resolved',
              pendingId,
              approved: false,
              reason,
              timedOut: outcome === 'timed_out',
              canceled: outcome === 'canceled',
            })
          }
          continue
        }

        const data = call.result.data
        events.push({
          kind: 'tool_result',
          toolName: call.name,
          success: call.result.success,
          contentItems: data?.content_items,
          searchResults: data?.results,
          grepResults: data?.knowledge_results,
        })
      }
    }
  }

  return events
}
