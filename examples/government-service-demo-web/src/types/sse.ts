// Embed Agent Chat SSE 事件的线上真实形状（事实来源：
// openspec/changes/government-service-demo-web/test-report.md §2.2、
// internal/types/chat.go StreamResponse、internal/agent/tools/persist.go）。
//
// 线格式固定是 `event: message` + `data: <json>`；事件真正的类型在 JSON 体的
// response_type 字段里，不是 SSE 的 event 名，也不是某个顶层 type 字段。

export type ResponseType =
  | 'agent_query'
  | 'thinking'
  | 'tool_call'
  | 'tool_result'
  | 'tool_approval_required'
  | 'tool_approval_resolved'
  | 'mcp_oauth_required'
  | 'mcp_oauth_resolved'
  | 'references'
  | 'memory_recalled'
  | 'answer'
  | 'reflection'
  | 'error'
  | 'session_title'
  | 'complete'

export interface StreamResponse {
  id: string
  response_type: ResponseType
  content: string
  done: boolean
  knowledge_references?: unknown[]
  session_id?: string
  assistant_message_id?: string
  tool_calls?: unknown[]
  data?: Record<string, unknown>
  usage?: unknown
  finish_reason?: string
}

/** MCP content item, mirrored inside a tool_result event's `data.content_items[]`. */
export interface McpContentItem {
  type: string
  text?: string
  [key: string]: unknown
}

/** `data` payload of a `response_type === 'tool_result'` (or `error`) event. */
export interface ToolResultData {
  tool_name: string
  success: boolean
  error?: string
  duration_ms?: number
  tool_call_id?: string
  output?: string
  content_items?: McpContentItem[]
  // knowledge_search
  results?: KnowledgeSearchResultItem[]
  // grep_chunks
  knowledge_results?: GrepChunkResultItem[]
  [key: string]: unknown
}

export interface KnowledgeSearchResultItem {
  chunk_id: string
  chunk_index: number
  content: string
  knowledge_id: string
  knowledge_title: string
  knowledge_base_id: string
  knowledge_base_type?: string
  match_type?: string
  query_type?: string
  score?: number
  source_query?: string
}

export interface GrepChunkResultItem {
  knowledge_id: string
  knowledge_title: string
  match_snippet: string
  chunk_hit_count: number
}

/** `data` payload of a `response_type === 'tool_approval_required'` event. */
export interface ToolApprovalRequiredData {
  pending_id: string
  service_id?: string
  service_name?: string
  mcp_tool_name: string
  description?: string
  args?: Record<string, unknown>
  args_json?: string
  timeout_seconds?: number
  requested_at_unix?: number
}

/** `data` payload of a `response_type === 'tool_approval_resolved'` event — the only
 * authoritative source for approve/reject/timeout/cancel (design.md D6). */
export interface ToolApprovalResolvedData {
  pending_id: string
  approved: boolean
  reason?: string
  timed_out: boolean
  canceled: boolean
}
