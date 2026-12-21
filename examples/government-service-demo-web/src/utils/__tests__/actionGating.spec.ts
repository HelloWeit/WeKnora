// design.md D6 / tasks.md 5.5：isActionAvailable 是一个纯函数，历史卡片保留展示，
// 但只有当前最新且符合结构化阶段的动作可点击——覆盖 spec.md「历史卡片动作按当前
// 阶段失效」的三个场景，以及"任意 Agent 请求在途时业务动作不可重复触发"。

import { describe, expect, it } from 'vitest'
import {
  applicationStatusPayload,
  materialCheckNeedsSupplementPayload,
  materialCheckPassedPayload,
  matterConfirmationPayload,
} from '../../derivation/__tests__/fixtures'
import type { DerivedState } from '../../derivation/types'
import type { MaterialWorkflowUi } from '../../types/materialWorkflow'
import { isActionAvailable } from '../actionGating'

function baseDerived(overrides: Partial<DerivedState> = {}): DerivedState {
  return {
    timeline: [],
    latestMatter: null,
    latestMaterialCheck: null,
    latestApplication: null,
    materials: [],
    overallMaterialStatus: null,
    humanReviewStatus: 'none',
    progress: [],
    ...overrides,
  }
}

function baseWorkflow(overrides: Partial<MaterialWorkflowUi> = {}): MaterialWorkflowUi {
  return { policyAcknowledged: true, confirmedMatterKey: null, materialSubmissionRecord: null, activeOperation: null, ...overrides }
}

const MATTER_CARD_ID = matterConfirmationPayload.card.id
const PASSED_CARD_ID = materialCheckPassedPayload.card.id
const NEEDS_SUPPLEMENT_CARD_ID = materialCheckNeedsSupplementPayload.card.id

describe('isActionAvailable — confirm', () => {
  it('政策尚未核对时，即使模型提前返回事项卡片也不可确认', () => {
    expect(
      isActionAvailable({
        actionKind: 'confirm',
        cardId: MATTER_CARD_ID,
        derived: baseDerived({ latestMatter: matterConfirmationPayload }),
        workflow: baseWorkflow({ policyAcknowledged: false }),
        isStreaming: false,
      }),
    ).toBe(false)
  })

  it('latestMatter 未确认、无提交记录、无材料结果、无受理结果、未在途时可用', () => {
    expect(
      isActionAvailable({
        actionKind: 'confirm',
        cardId: MATTER_CARD_ID,
        derived: baseDerived({ latestMatter: matterConfirmationPayload }),
        workflow: baseWorkflow(),
        isStreaming: false,
      }),
    ).toBe(true)
  })

  it('历史卡片（非当前 latestMatter）不可点击', () => {
    expect(
      isActionAvailable({
        actionKind: 'confirm',
        cardId: 'some-older-matter-card-id',
        derived: baseDerived({ latestMatter: matterConfirmationPayload }),
        workflow: baseWorkflow(),
        isStreaming: false,
      }),
    ).toBe(false)
  })

  it('confirmedMatterKey 已等于当前事项时不可再次点击', () => {
    expect(
      isActionAvailable({
        actionKind: 'confirm',
        cardId: MATTER_CARD_ID,
        derived: baseDerived({ latestMatter: matterConfirmationPayload }),
        workflow: baseWorkflow({ confirmedMatterKey: MATTER_CARD_ID }),
        isStreaming: false,
      }),
    ).toBe(false)
  })

  it('已产生材料提交记录后不可再次点击', () => {
    expect(
      isActionAvailable({
        actionKind: 'confirm',
        cardId: MATTER_CARD_ID,
        derived: baseDerived({ latestMatter: matterConfirmationPayload }),
        workflow: baseWorkflow({
          confirmedMatterKey: MATTER_CARD_ID,
          materialSubmissionRecord: { package: 'complete', displayText: '已提交 A：完整材料包', submittedAt: 1 },
        }),
        isStreaming: false,
      }),
    ).toBe(false)
  })

  it('已进入材料阶段（存在材料核验结果）后旧确认按钮失效', () => {
    expect(
      isActionAvailable({
        actionKind: 'confirm',
        cardId: MATTER_CARD_ID,
        derived: baseDerived({ latestMatter: matterConfirmationPayload, latestMaterialCheck: materialCheckPassedPayload }),
        workflow: baseWorkflow({ confirmedMatterKey: MATTER_CARD_ID }),
        isStreaming: false,
      }),
    ).toBe(false)
  })

  it('已产生受理结果后旧确认按钮失效', () => {
    expect(
      isActionAvailable({
        actionKind: 'confirm',
        cardId: MATTER_CARD_ID,
        derived: baseDerived({ latestMatter: matterConfirmationPayload, latestApplication: applicationStatusPayload }),
        workflow: baseWorkflow(),
        isStreaming: false,
      }),
    ).toBe(false)
  })

  it('任意 Agent 请求在途时不可点击', () => {
    expect(
      isActionAvailable({
        actionKind: 'confirm',
        cardId: MATTER_CARD_ID,
        derived: baseDerived({ latestMatter: matterConfirmationPayload }),
        workflow: baseWorkflow(),
        isStreaming: true,
      }),
    ).toBe(false)
  })
})

describe('isActionAvailable — submit_review', () => {
  it('材料核验通过、人工复核未开始、未在途时可用', () => {
    expect(
      isActionAvailable({
        actionKind: 'submit_review',
        cardId: PASSED_CARD_ID,
        derived: baseDerived({ latestMaterialCheck: materialCheckPassedPayload, overallMaterialStatus: 'passed' }),
        workflow: baseWorkflow(),
        isStreaming: false,
      }),
    ).toBe(true)
  })

  it('历史材料核验卡片（非当前 latestMaterialCheck）不可点击', () => {
    expect(
      isActionAvailable({
        actionKind: 'submit_review',
        cardId: 'some-older-material-check-card-id',
        derived: baseDerived({ latestMaterialCheck: materialCheckPassedPayload, overallMaterialStatus: 'passed' }),
        workflow: baseWorkflow(),
        isStreaming: false,
      }),
    ).toBe(false)
  })

  it('overallMaterialStatus 不是 passed 时不可点击', () => {
    expect(
      isActionAvailable({
        actionKind: 'submit_review',
        cardId: NEEDS_SUPPLEMENT_CARD_ID,
        derived: baseDerived({
          latestMaterialCheck: materialCheckNeedsSupplementPayload,
          overallMaterialStatus: 'needs_supplement',
        }),
        workflow: baseWorkflow(),
        isStreaming: false,
      }),
    ).toBe(false)
  })

  it('已进入审批（humanReviewStatus 非 none）后旧提交审核按钮失效', () => {
    expect(
      isActionAvailable({
        actionKind: 'submit_review',
        cardId: PASSED_CARD_ID,
        derived: baseDerived({
          latestMaterialCheck: materialCheckPassedPayload,
          overallMaterialStatus: 'passed',
          humanReviewStatus: 'pending',
        }),
        workflow: baseWorkflow(),
        isStreaming: false,
      }),
    ).toBe(false)
  })

  it('已产生受理结果后旧提交审核按钮失效', () => {
    expect(
      isActionAvailable({
        actionKind: 'submit_review',
        cardId: PASSED_CARD_ID,
        derived: baseDerived({
          latestMaterialCheck: materialCheckPassedPayload,
          overallMaterialStatus: 'passed',
          latestApplication: applicationStatusPayload,
        }),
        workflow: baseWorkflow(),
        isStreaming: false,
      }),
    ).toBe(false)
  })

  it('任意 Agent 请求在途时不可点击', () => {
    expect(
      isActionAvailable({
        actionKind: 'submit_review',
        cardId: PASSED_CARD_ID,
        derived: baseDerived({ latestMaterialCheck: materialCheckPassedPayload, overallMaterialStatus: 'passed' }),
        workflow: baseWorkflow(),
        isStreaming: true,
      }),
    ).toBe(false)
  })
})

describe('isActionAvailable — resubmit_complete', () => {
  it('材料核验为 needs_supplement 且无在途操作时可用', () => {
    expect(
      isActionAvailable({
        actionKind: 'resubmit_complete',
        cardId: NEEDS_SUPPLEMENT_CARD_ID,
        derived: baseDerived({
          latestMaterialCheck: materialCheckNeedsSupplementPayload,
          overallMaterialStatus: 'needs_supplement',
        }),
        workflow: baseWorkflow(),
        isStreaming: false,
      }),
    ).toBe(true)
  })

  it('新材料核验结果（passed）到达后，旧异常卡片的恢复动作立即失效', () => {
    // 旧卡片仍在时间线中展示（cardId 是旧的 needs_supplement 卡片），
    // 但 derived.latestMaterialCheck 已经变成新的 passed 卡片。
    expect(
      isActionAvailable({
        actionKind: 'resubmit_complete',
        cardId: NEEDS_SUPPLEMENT_CARD_ID,
        derived: baseDerived({ latestMaterialCheck: materialCheckPassedPayload, overallMaterialStatus: 'passed' }),
        workflow: baseWorkflow(),
        isStreaming: false,
      }),
    ).toBe(false)
  })

  it('workflow.activeOperation 为 material_check 时（恢复请求已在途）不可重复点击', () => {
    expect(
      isActionAvailable({
        actionKind: 'resubmit_complete',
        cardId: NEEDS_SUPPLEMENT_CARD_ID,
        derived: baseDerived({
          latestMaterialCheck: materialCheckNeedsSupplementPayload,
          overallMaterialStatus: 'needs_supplement',
        }),
        workflow: baseWorkflow({ activeOperation: 'material_check' }),
        isStreaming: false,
      }),
    ).toBe(false)
  })

  it('已产生受理结果后旧异常恢复动作失效', () => {
    expect(
      isActionAvailable({
        actionKind: 'resubmit_complete',
        cardId: NEEDS_SUPPLEMENT_CARD_ID,
        derived: baseDerived({
          latestMaterialCheck: materialCheckNeedsSupplementPayload,
          overallMaterialStatus: 'needs_supplement',
          latestApplication: applicationStatusPayload,
        }),
        workflow: baseWorkflow(),
        isStreaming: false,
      }),
    ).toBe(false)
  })

  it('任意 Agent 请求在途时不可点击', () => {
    expect(
      isActionAvailable({
        actionKind: 'resubmit_complete',
        cardId: NEEDS_SUPPLEMENT_CARD_ID,
        derived: baseDerived({
          latestMaterialCheck: materialCheckNeedsSupplementPayload,
          overallMaterialStatus: 'needs_supplement',
        }),
        workflow: baseWorkflow(),
        isStreaming: true,
      }),
    ).toBe(false)
  })
})

describe('isActionAvailable — 受理完成后流程动作全部失效', () => {
  const derivedWithApplication = baseDerived({
    latestMatter: matterConfirmationPayload,
    latestMaterialCheck: materialCheckPassedPayload,
    overallMaterialStatus: 'passed',
    humanReviewStatus: 'approved',
    latestApplication: applicationStatusPayload,
  })

  it.each([
    ['confirm', MATTER_CARD_ID],
    ['submit_review', PASSED_CARD_ID],
    ['resubmit_complete', PASSED_CARD_ID],
  ] as const)('%s 在已受理后返回 false', (actionKind, cardId) => {
    expect(
      isActionAvailable({
        actionKind,
        cardId,
        derived: derivedWithApplication,
        workflow: baseWorkflow(),
        isStreaming: false,
      }),
    ).toBe(false)
  })
})
