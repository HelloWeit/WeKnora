// government-service-demo-web-polish design.md D2 / tasks.md 3.3, 5.3: pure
// five-state mapping for MaterialVerificationControl.vue's "核验材料" button,
// extracted into a plain function (no Vue/Pinia import) so the state decision
// is unit-testable without mounting the component — this project has no
// jsdom/@vue/test-utils configured (vitest.config.ts uses environment: 'node'),
// so component-mount tests aren't available here.
//
// "核验中" MUST be driven only by `workflow.activeOperation === 'material_check'`,
// never by the store's global `isStreaming` — a policy question, matter
// confirmation, or submit-for-review request also sets `isStreaming` and must
// not make this button show "核验中…". This function deliberately takes no
// `isStreaming` parameter at all, so that constraint holds structurally.

import type { OverallMaterialStatus } from '../types/protocol'
import type { MaterialWorkflowUi } from '../types/materialWorkflow'

export type MaterialVerificationState = 'waiting' | 'ready' | 'checking' | 'passed' | 'needs_supplement'

export function materialVerificationState(
  workflow: Pick<MaterialWorkflowUi, 'materialSubmissionRecord' | 'activeOperation'>,
  overallMaterialStatus: OverallMaterialStatus | null,
): MaterialVerificationState {
  if (workflow.activeOperation === 'material_check') return 'checking'
  if (overallMaterialStatus === 'passed') return 'passed'
  if (overallMaterialStatus === 'needs_supplement') return 'needs_supplement'
  if (workflow.materialSubmissionRecord != null) return 'ready'
  return 'waiting'
}

export const MATERIAL_VERIFICATION_LABEL: Record<MaterialVerificationState, string> = {
  waiting: '等待群众提交材料',
  ready: '核验材料',
  checking: '核验中…',
  passed: '材料核验完成',
  needs_supplement: '等待群众补充材料',
}

/**
 * spec.md「历史卡片动作按当前阶段失效」：只有「已提交，待核验」且当前没有
 * 任何 Agent 请求时才可点击。全局 isStreaming 只影响可用性，不改变五态文案，
 * 因而政策咨询等请求不会被误标为“核验中…”。
 */
export function isMaterialVerificationClickable(state: MaterialVerificationState, isStreaming = false): boolean {
  return state === 'ready' && !isStreaming
}
