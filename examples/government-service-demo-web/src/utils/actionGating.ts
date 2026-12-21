// Shared contract between conversation/store logic (Agent B, owns the real
// implementation) and card components (Agent C, only calls this — never
// re-derives its own gating rules) for government-service-demo-web-polish
// design.md D6 / tasks 4.3.
//
// A pure function: given the current DerivedState + MaterialWorkflowUi +
// whether a request is in flight, decide whether ONE specific card action
// instance is still clickable. Historical cards stay visible for narration,
// but only the current, structurally-still-valid action may be clicked —
// this is what prevents re-confirming/re-verifying/re-submitting.
//
// NOTE for whoever implements the body: this must not import Vue/Pinia (keep
// it a plain, independently-testable function per design.md D6's "pure
// function of already-derived fields" requirement).

import type { DerivedState } from '../derivation/types'
import type { MaterialWorkflowUi } from '../types/materialWorkflow'

export type GatableActionKind = 'confirm' | 'submit_review' | 'resubmit_complete'

export interface ActionGateContext {
  /** The kind of action this specific button instance represents. */
  actionKind: GatableActionKind
  /** Stable identity of the card this action button lives on (e.g. `card.id`),
   * used to tell "the current/latest card of this type" apart from an older
   * one still shown in the timeline for narration. */
  cardId: string
  derived: DerivedState
  workflow: MaterialWorkflowUi
  isStreaming: boolean
}

/**
 * design.md D6:
 * - `confirm`: only on the card that IS `derived.latestMatter`, only when
 *   `workflow.confirmedMatterKey` is not already this card's key, only when
 *   there's no material submission record yet, no material result yet, no
 *   application result yet, and `!isStreaming`.
 * - `submit_review`: only on the card that IS `derived.latestMaterialCheck`,
 *   only when `overallMaterialStatus === 'passed'`, `humanReviewStatus ===
 *   'none'`, no application result yet, and `!isStreaming`.
 * - `resubmit_complete`: only on the card that IS `derived.latestMaterialCheck`,
 *   only when `overallMaterialStatus === 'needs_supplement'` and
 *   `workflow.activeOperation == null` (isStreaming is a superset of this in
 *   practice, but both are checked since the general "any in-flight Agent
 *   request disables business actions" rule and the operation-specific rule
 *   are two separately stated constraints in D6).
 * - Once `derived.latestApplication` exists (accepted), every kind returns false.
 */
export function isActionAvailable(ctx: ActionGateContext): boolean {
  const { actionKind, cardId, derived, workflow, isStreaming } = ctx

  // D6 bullet 4: any in-flight Agent request disables every business action;
  // D6 bullet 5: an accepted application ends the flow for every kind.
  if (isStreaming) return false
  if (derived.latestApplication) return false

  if (actionKind === 'confirm') {
    if (!derived.latestMatter || derived.latestMatter.card.id !== cardId) return false
    if (!workflow.policyAcknowledged) return false
    if (workflow.confirmedMatterKey === cardId) return false
    if (workflow.materialSubmissionRecord) return false
    if (derived.latestMaterialCheck) return false
    return true
  }

  if (actionKind === 'submit_review') {
    if (!derived.latestMaterialCheck || derived.latestMaterialCheck.card.id !== cardId) return false
    if (derived.overallMaterialStatus !== 'passed') return false
    if (derived.humanReviewStatus !== 'none') return false
    return true
  }

  // actionKind === 'resubmit_complete'
  if (!derived.latestMaterialCheck || derived.latestMaterialCheck.card.id !== cardId) return false
  if (derived.overallMaterialStatus !== 'needs_supplement') return false
  if (workflow.activeOperation !== null) return false
  return true
}
