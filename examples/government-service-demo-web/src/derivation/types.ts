// 卡片派生管线的共享类型（design.md D3）。实时 SSE 与历史回放（D10）都先被
// 归一化成 NormalizedEvent[]，再喂给同一个 deriveTimeline 纯函数——
// 这样两条路径永远用同一套派生逻辑，不会出现"实时一个样、刷新后又一个样"。

import type { DemoProtocolPayload, MaterialItem, OverallMaterialStatus } from '../types/protocol'
import type { KnowledgeSearchResultItem, GrepChunkResultItem } from '../types/sse'
import type { RegionKey } from '../config/runtimeConfig'

export interface NormalizedToolResultEvent {
  kind: 'tool_result'
  toolName: string
  success: boolean
  error?: string
  /** content_items / results / knowledge_results, already lifted out of the wire envelope. */
  contentItems?: Array<{ type: string; text?: string }>
  searchResults?: KnowledgeSearchResultItem[]
  grepResults?: GrepChunkResultItem[]
}

export interface NormalizedApprovalRequiredEvent {
  kind: 'approval_required'
  pendingId: string
  mcpToolName: string
}

export interface NormalizedApprovalResolvedEvent {
  kind: 'approval_resolved'
  pendingId: string
  approved: boolean
  reason?: string
  timedOut: boolean
  canceled: boolean
}

/** The human approved, but the gated tool call itself then failed to execute
 * (spec.md「超时取消与工具失败不伪装成人工退回」Scenario: "审核已通过但
 * submit_demo_application 执行失败" → "模拟提交执行失败", never rendered as a
 * rejection). This is structurally distinct from NormalizedApprovalResolvedEvent
 * because the human's decision (approved=true) and the tool's own execution
 * outcome are two separate facts that arrive at two separate times. */
export interface NormalizedApprovalExecFailedEvent {
  kind: 'approval_exec_failed'
  pendingId: string
}

/** Structural signal only — never derived from parsing message content (D3/D6/D10). */
export interface NormalizedPendingUnrecoverableEvent {
  kind: 'pending_unrecoverable'
}

export interface NormalizedUserMessageEvent {
  kind: 'user_message'
  content: string
}

export interface NormalizedAssistantTextEvent {
  kind: 'assistant_text'
  content: string
}

export type NormalizedEvent =
  | NormalizedUserMessageEvent
  | NormalizedAssistantTextEvent
  | NormalizedToolResultEvent
  | NormalizedApprovalRequiredEvent
  | NormalizedApprovalResolvedEvent
  | NormalizedApprovalExecFailedEvent
  | NormalizedPendingUnrecoverableEvent

// ---- Derived (output) shapes ----

export interface PolicyReferenceItem {
  knowledgeId: string
  knowledgeTitle: string
  snippet?: string
  score?: number
  tag?: string
}

export interface PolicyReferenceEntry {
  kind: 'policy_reference'
  entryId: string
  region: RegionKey | null
  items: PolicyReferenceItem[]
}

export interface McpCardEntry {
  kind: 'mcp_card'
  entryId: string
  cardType: DemoProtocolPayload['card']['type']
  payload: DemoProtocolPayload
}

export type ApprovalOutcome = 'approved' | 'rejected' | 'timed_out' | 'canceled' | 'exec_failed'

export interface ApprovalPendingEntry {
  kind: 'approval_pending'
  entryId: string
  pendingId: string
  matterName?: string
  region?: string
  materialSummary?: string
  materialsStatus?: OverallMaterialStatus
  resolved: false
}

export interface ApprovalResolvedEntry {
  kind: 'approval_resolved'
  entryId: string
  pendingId: string
  outcome: ApprovalOutcome
  reason?: string
  matterName?: string
  region?: string
  resolved: true
}

export interface PendingUnrecoverableEntry {
  kind: 'pending_unrecoverable'
  entryId: string
}

export interface UserMessageEntry {
  kind: 'user_message'
  entryId: string
  content: string
}

export interface AssistantTextEntry {
  kind: 'assistant_text'
  entryId: string
  content: string
}

export type TimelineEntry =
  | UserMessageEntry
  | AssistantTextEntry
  | McpCardEntry
  | PolicyReferenceEntry
  | ApprovalPendingEntry
  | ApprovalResolvedEntry
  | PendingUnrecoverableEntry

export type ProgressStepStatus =
  | 'pending'
  | 'awaiting_confirmation'
  | 'in_progress'
  | 'done'
  | 'needs_supplement'
  | 'rejected'
  | 'failed'

export interface ProgressStep {
  key:
    | 'understanding'
    | 'policy_check'
    | 'matter_matched'
    | 'material_check'
    | 'human_review'
    | 'accepted'
  status: ProgressStepStatus
}

export interface DerivedState {
  timeline: TimelineEntry[]
  latestMatter: DemoProtocolPayload | null
  latestMaterialCheck: DemoProtocolPayload | null
  latestApplication: DemoProtocolPayload | null
  materials: MaterialItem[]
  overallMaterialStatus: OverallMaterialStatus | null
  humanReviewStatus: ApprovalOutcome | 'pending' | 'none'
  progress: ProgressStep[]
}
