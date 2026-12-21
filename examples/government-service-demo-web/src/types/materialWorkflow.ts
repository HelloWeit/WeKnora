// Shared contract between conversation.ts (owner/writer) and the components
// that read it to render MaterialPackageChoice / MaterialVerificationControl
// / history-card gating (government-service-demo-web-polish design.md D2/D6).
//
// This is intentionally the ONLY new piece of frontend-local business-adjacent
// state in this change. It is NOT a parallel state machine: every field here
// is either (a) a plain UI record of something the citizen/staff did in THIS
// browser tab (policyAcknowledged, confirmedMatterKey, materialSubmissionRecord — never itself
// rendered as a card or business status), or (b) a transient marker of which
// button currently has an in-flight request (activeOperation). All actual
// business state (matched/passed/needs_supplement/pending/accepted/...)
// continues to come exclusively from DerivedState (design.md D3).

import type { MaterialPackage } from './protocol'

/** Identifies "this specific matter_confirmation card, already matched" —
 * used only to gate "don't show material buttons before the citizen has
 * clicked 确认办理 on THIS matter", never to assert a business fact. A stable
 * string key derived from the matched card's own identity (e.g. its
 * `card.id`), not a guess parsed from model text. */
export type ConfirmedMatterKey = string

export interface MaterialSubmissionRecord {
  package: MaterialPackage
  /** Exact text appended to the timeline as the citizen's local record, e.g. "已提交 A：完整材料包". */
  displayText: string
  submittedAt: number
}

/** Which single in-flight Agent request (if any) this session's one gated
 * button (核验材料) is currently waiting on. MUST NOT be conflated with the
 * store's global `isStreaming` — a policy question, matter confirmation, or
 * submit-for-review request also sets `isStreaming` and is not this. */
export type ActiveOperation = 'material_check' | null

export interface MaterialWorkflowUi {
  policyAcknowledged: boolean
  confirmedMatterKey: ConfirmedMatterKey | null
  materialSubmissionRecord: MaterialSubmissionRecord | null
  activeOperation: ActiveOperation
}

export function emptyMaterialWorkflowUi(): MaterialWorkflowUi {
  return { policyAcknowledged: false, confirmedMatterKey: null, materialSubmissionRecord: null, activeOperation: null }
}
