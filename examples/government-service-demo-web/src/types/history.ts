// GET /api/v1/embed/:channel_id/messages/:session_id/load 返回形状
// （事实来源：test-report.md §2.2(b)(c)）。data 是消息数组本身，不是 data.messages。

import type { ToolResultData } from './sse'

export interface HistoryToolCallResult {
  success: boolean
  output?: string
  data?: ToolResultData
  error?: string
}

export interface HistoryToolCall {
  id: string
  name: string
  args?: Record<string, unknown>
  result: HistoryToolCallResult | null
  duration?: number
}

export interface HistoryAgentStep {
  iteration: number
  thought?: string
  reasoning_content?: string
  tool_calls: HistoryToolCall[]
  timestamp: string
}

export interface HistoryMessage {
  id?: string
  role: 'user' | 'assistant' | string
  content: string
  is_completed: boolean
  knowledge_references?: unknown[]
  agent_steps?: HistoryAgentStep[]
  agent_duration_ms?: number
  agent_id?: string
  model_id?: string
}

/** A still-pending assistant turn: is_completed=false and no agent_steps key at all
 * (design.md D-Context §6 / D6 / D10 — the only structural signal for the pending-refresh
 * degradation; NOT inferred from content text). */
export function isUnrecoverablePendingMessage(msg: HistoryMessage): boolean {
  return msg.role === 'assistant' && msg.is_completed === false && !('agent_steps' in msg)
}
