// government-service-demo-web-polish tasks.md 5.3: MaterialVerificationControl
// 五态映射测试。重点覆盖 spec.md「核验材料按钮的状态驱动展示」表格里的五态，
// 以及"核验中"只能由 activeOperation === 'material_check' 触发——本函数的签名
// 本身就不接受 isStreaming 参数，从结构上保证了这一点，这里再显式断言一次。

import { describe, expect, it } from 'vitest'
import {
  MATERIAL_VERIFICATION_LABEL,
  isMaterialVerificationClickable,
  materialVerificationState,
} from '../materialVerificationState'
import type { MaterialWorkflowUi } from '../../types/materialWorkflow'

function workflow(overrides: Partial<MaterialWorkflowUi> = {}): Pick<
  MaterialWorkflowUi,
  'materialSubmissionRecord' | 'activeOperation'
> {
  return {
    materialSubmissionRecord: null,
    activeOperation: null,
    ...overrides,
  }
}

describe('materialVerificationState', () => {
  it('群众尚未提交材料包 → waiting，禁用', () => {
    const state = materialVerificationState(workflow(), null)
    expect(state).toBe('waiting')
    expect(MATERIAL_VERIFICATION_LABEL[state]).toBe('等待群众提交材料')
    expect(isMaterialVerificationClickable(state)).toBe(false)
  })

  it('已提交材料包、尚未核验、无在途操作 → ready，高亮可点击', () => {
    const state = materialVerificationState(
      workflow({ materialSubmissionRecord: { package: 'complete', displayText: '已提交 A：完整材料包', submittedAt: 1 } }),
      null,
    )
    expect(state).toBe('ready')
    expect(MATERIAL_VERIFICATION_LABEL[state]).toBe('核验材料')
    expect(isMaterialVerificationClickable(state)).toBe(true)
  })

  it('activeOperation === material_check → checking，禁用', () => {
    const state = materialVerificationState(
      workflow({
        materialSubmissionRecord: { package: 'complete', displayText: '已提交 A：完整材料包', submittedAt: 1 },
        activeOperation: 'material_check',
      }),
      null,
    )
    expect(state).toBe('checking')
    expect(MATERIAL_VERIFICATION_LABEL[state]).toBe('核验中…')
    expect(isMaterialVerificationClickable(state)).toBe(false)
  })

  it('overallMaterialStatus === passed → passed，不再高亮', () => {
    const state = materialVerificationState(
      workflow({ materialSubmissionRecord: { package: 'complete', displayText: '已提交 A：完整材料包', submittedAt: 1 } }),
      'passed',
    )
    expect(state).toBe('passed')
    expect(MATERIAL_VERIFICATION_LABEL[state]).toBe('材料核验完成')
    expect(isMaterialVerificationClickable(state)).toBe(false)
  })

  it('overallMaterialStatus === needs_supplement → needs_supplement，按钮本身不可点击', () => {
    const state = materialVerificationState(
      workflow({ materialSubmissionRecord: { package: 'incomplete', displayText: '已提交 B：异常材料包', submittedAt: 1 } }),
      'needs_supplement',
    )
    expect(state).toBe('needs_supplement')
    expect(MATERIAL_VERIFICATION_LABEL[state]).toBe('等待群众补充材料')
    expect(isMaterialVerificationClickable(state)).toBe(false)
  })

  it('其他类型请求处于全局 isStreaming 时保持 ready 文案但禁用点击，不误显示"核验中"', () => {
    // 模拟"政策咨询/事项确认/提交审核正在发起流式请求，但与材料核验无关"的场景：
    // activeOperation 仍是 null，即便调用方此刻 isStreaming=true，本函数也应给出 ready。
    const state = materialVerificationState(
      workflow({ materialSubmissionRecord: { package: 'complete', displayText: '已提交 A：完整材料包', submittedAt: 1 } }),
      null,
    )
    expect(state).toBe('ready')
    expect(state).not.toBe('checking')
    expect(isMaterialVerificationClickable(state, true)).toBe(false)
  })
})
