// 卡片派生管线核心（design.md D3）：一个纯函数 reducer，把归一化后的事件序列
// 折叠成左侧卡片时间线 + 右侧状态面板所需的派生状态。实时 SSE 和历史回放
// （design.md D10）都调用这同一个函数，保证两条路径行为一致。
//
// 三类来源严格分流（不得混用）：
//   - MCP 协议卡片：extractDemoProtocolPayload(tool_result.content_items)
//   - 引用派生卡片：tool_result.results / tool_result.knowledge_results
//   - 审批派生卡片：approval_required / approval_resolved（never ToolResult.Success）
//
// entryId 用「调用内本地计数器」而不是模块级全局计数器生成：调用方（会话 store）
// 每次都用「历史事件 + 累计到当前的实时事件」整个前缀重新调用本函数（见
// stores/conversation.ts），只要输入前缀不变、只在末尾追加新事件，
// 本地计数器就能在每次重算时给同一位置的卡片分配相同的 entryId，
// Vue :key 才能保持稳定、不会因为后面来了新事件就把前面的卡片全部重新挂载。

import type { RegionKey } from '../config/runtimeConfig'
import { extractDemoProtocolPayload } from './mcpProtocol'
import type {
  ApprovalOutcome,
  ApprovalPendingEntry,
  ApprovalResolvedEntry,
  DerivedState,
  NormalizedEvent,
  PolicyReferenceItem,
  ProgressStepStatus,
} from './types'
import { hasPolicyResponseEvidence } from '../utils/policyReviewState'

interface DeriveContext {
  state: DerivedState
  regionForReferences: RegionKey | null
  seq: number
}

function nextEntryId(ctx: DeriveContext, prefix: string): string {
  ctx.seq += 1
  return `${prefix}-${ctx.seq}`
}

function emptyState(): DerivedState {
  return {
    timeline: [],
    latestMatter: null,
    latestMaterialCheck: null,
    latestApplication: null,
    materials: [],
    overallMaterialStatus: null,
    humanReviewStatus: 'none',
    progress: [],
  }
}

function currentApprovalRegion(state: DerivedState): string | undefined {
  return state.latestMatter?.region
}

function currentApprovalMatterName(state: DerivedState): string | undefined {
  return state.latestMatter?.matter_name
}

function currentMaterialSummary(state: DerivedState): string | undefined {
  return state.latestMaterialCheck?.summary
}

export function deriveTimeline(
  events: NormalizedEvent[],
  regionForReferences: RegionKey | null = null,
  policyAcknowledged = false,
): DerivedState {
  const ctx: DeriveContext = { state: emptyState(), regionForReferences, seq: 0 }
  const { state } = ctx

  for (const evt of events) {
    switch (evt.kind) {
      case 'user_message': {
        state.timeline.push({ kind: 'user_message', entryId: nextEntryId(ctx, 'user'), content: evt.content })
        break
      }
      case 'assistant_text': {
        if (evt.content.trim()) {
          state.timeline.push({ kind: 'assistant_text', entryId: nextEntryId(ctx, 'assistant'), content: evt.content })
        }
        break
      }
      case 'tool_result': {
        applyToolResult(ctx, evt)
        break
      }
      case 'approval_required': {
        const entry: ApprovalPendingEntry = {
          kind: 'approval_pending',
          entryId: nextEntryId(ctx, 'approval-pending'),
          pendingId: evt.pendingId,
          matterName: currentApprovalMatterName(state),
          region: currentApprovalRegion(state),
          materialSummary: currentMaterialSummary(state),
          materialsStatus: state.overallMaterialStatus ?? undefined,
          resolved: false,
        }
        state.timeline.push(entry)
        state.humanReviewStatus = 'pending'
        break
      }
      case 'approval_resolved': {
        applyApprovalResolved(ctx, evt)
        break
      }
      case 'approval_exec_failed': {
        applyResolvedOutcome(ctx, evt.pendingId, 'exec_failed', undefined)
        break
      }
      case 'pending_unrecoverable': {
        state.timeline.push({ kind: 'pending_unrecoverable', entryId: nextEntryId(ctx, 'pending-unrecoverable') })
        break
      }
    }
  }

  state.progress = computeProgressSteps(state, regionForReferences, policyAcknowledged)
  return state
}

function applyToolResult(ctx: DeriveContext, evt: Extract<NormalizedEvent, { kind: 'tool_result' }>): void {
  const { state } = ctx
  if (evt.toolName === 'knowledge_search' || evt.toolName === 'grep_chunks') {
    const items: PolicyReferenceItem[] = []
    if (evt.searchResults) {
      for (const r of evt.searchResults) {
        items.push({
          knowledgeId: r.knowledge_id,
          knowledgeTitle: r.knowledge_title,
          snippet: r.content,
          score: r.score,
        })
      }
    }
    if (evt.grepResults) {
      for (const r of evt.grepResults) {
        items.push({
          knowledgeId: r.knowledge_id,
          knowledgeTitle: r.knowledge_title,
          snippet: r.match_snippet,
        })
      }
    }
    if (items.length > 0) {
      state.timeline.push({
        kind: 'policy_reference',
        entryId: nextEntryId(ctx, 'policy-reference'),
        region: ctx.regionForReferences,
        items,
      })
    }
    return
  }

  if (!evt.success) return

  const payload = extractDemoProtocolPayload(evt.contentItems)
  if (!payload) return

  state.timeline.push({ kind: 'mcp_card', entryId: nextEntryId(ctx, 'mcp-card'), cardType: payload.card.type, payload })

  if (payload.card.type === 'matter_confirmation' && payload.card.status === 'matched') {
    state.latestMatter = payload
  }
  if (payload.card.type === 'material_check') {
    state.latestMaterialCheck = payload
    state.materials = payload.materials || []
    state.overallMaterialStatus = payload.overall_status ?? null
  }
  if (payload.card.type === 'application_status') {
    state.latestApplication = payload
  }
}

function findOpenPendingIndex(state: DerivedState, pendingId: string): number {
  return state.timeline.findIndex(
    (e): e is ApprovalPendingEntry => e.kind === 'approval_pending' && e.pendingId === pendingId,
  )
}

function applyApprovalResolved(ctx: DeriveContext, evt: Extract<NormalizedEvent, { kind: 'approval_resolved' }>): void {
  const outcome: ApprovalOutcome = evt.approved
    ? 'approved'
    : evt.timedOut
      ? 'timed_out'
      : evt.canceled
        ? 'canceled'
        : 'rejected'

  if (outcome === 'approved') {
    ctx.state.humanReviewStatus = 'approved'
    // No dedicated "approved" card — success is confirmed by the subsequent
    // application_status MCP card (design.md D6), UNLESS the gated tool call
    // itself then fails to execute, in which case a later
    // NormalizedApprovalExecFailedEvent upgrades this to 'exec_failed'
    // (spec.md「超时取消与工具失败不伪装成人工退回」). Just drop the pending
    // card here so it doesn't linger as "waiting".
    const pendingIndex = findOpenPendingIndex(ctx.state, evt.pendingId)
    if (pendingIndex >= 0) ctx.state.timeline.splice(pendingIndex, 1)
    return
  }

  applyResolvedOutcome(ctx, evt.pendingId, outcome, evt.reason)
}

/** Shared by both approval_resolved (rejected/timed_out/canceled) and
 * approval_exec_failed (approved, but the subsequent tool execution failed) —
 * both render the same ApprovalResolvedCard, just with a different outcome label. */
function applyResolvedOutcome(
  ctx: DeriveContext,
  pendingId: string,
  outcome: ApprovalOutcome,
  reason: string | undefined,
): void {
  const { state } = ctx
  state.humanReviewStatus = outcome

  const resolvedEntry: ApprovalResolvedEntry = {
    kind: 'approval_resolved',
    entryId: nextEntryId(ctx, 'approval-resolved'),
    pendingId,
    outcome,
    reason,
    matterName: currentApprovalMatterName(state),
    region: currentApprovalRegion(state),
    resolved: true,
  }

  const pendingIndex = findOpenPendingIndex(state, pendingId)
  if (pendingIndex >= 0) {
    state.timeline.splice(pendingIndex, 1, resolvedEntry)
  } else {
    state.timeline.push(resolvedEntry)
  }
}

export function computeProgressSteps(
  state: DerivedState,
  confirmedRegion: RegionKey | null,
  policyAcknowledged = false,
): DerivedState['progress'] {
  const hasAssistantText = state.timeline.some((e) => e.kind === 'assistant_text')
  const hasPolicyEvidence = hasPolicyResponseEvidence(state.timeline, confirmedRegion)
  const matterMatched = state.latestMatter?.card.status === 'matched'
  const materialDone = state.overallMaterialStatus === 'passed'
  const materialNeedsSupplement = state.overallMaterialStatus === 'needs_supplement'
  const accepted = state.latestApplication?.card.status === 'accepted' || state.latestApplication?.status === 'accepted'

  return [
    { key: 'understanding', status: hasAssistantText ? 'done' : 'pending' },
    {
      key: 'policy_check',
      status: policyAcknowledged ? 'done' : hasPolicyEvidence ? 'awaiting_confirmation' : 'pending',
    },
    { key: 'matter_matched', status: matterMatched ? 'done' : 'pending' },
    {
      key: 'material_check',
      status: materialDone ? 'done' : materialNeedsSupplement ? 'needs_supplement' : 'pending',
    },
    { key: 'human_review', status: humanReviewProgressStatus(state.humanReviewStatus) },
    { key: 'accepted', status: accepted ? 'done' : 'pending' },
  ]
}

function humanReviewProgressStatus(status: DerivedState['humanReviewStatus']): ProgressStepStatus {
  switch (status) {
    case 'approved':
      return 'done'
    case 'rejected':
      return 'rejected'
    case 'timed_out':
    case 'canceled':
    case 'exec_failed':
      return 'failed'
    case 'pending':
      return 'in_progress'
    default:
      return 'pending'
  }
}
