// design.md D5 / tasks.md 5.1：四类自包含指令模板的字段正确性、"不再只发送
// 按钮文案"的回归断言，以及结构化字段缺失时"不得用写死值掩盖状态缺失"的契约。

import { describe, expect, it } from 'vitest'
import {
  confirmMatterMessage,
  materialCheckMessage,
  policyAcknowledgementMessage,
  resubmitCompleteMessage,
  submitReviewMessage,
} from '../actionMessages'

const XIAN_MATTER = {
  region: '西安市',
  matterCode: 'GJJ_RENT_WITHDRAWAL',
  matterName: '住房公积金租房提取',
}

describe('policyAcknowledgementMessage', () => {
  it('生成事项匹配唯一入口所需的自包含政策核对消息', () => {
    expect(policyAcknowledgementMessage({ region: '西安市', withdrawalReason: '租房提取' })).toBe(
      '【群众操作：政策已核对】\n' +
        '办理地区：西安市\n' +
        '提取情形：租房提取\n' +
        '当前阶段：政策核对完成\n' +
        '请进入事项匹配阶段，调用事项匹配工具。',
    )
  })

  it('地区或提取情形缺失时拒绝构造', () => {
    expect(policyAcknowledgementMessage({ region: '', withdrawalReason: '租房提取' })).toBeNull()
    expect(policyAcknowledgementMessage({ region: '西安市', withdrawalReason: null })).toBeNull()
  })
})

describe('confirmMatterMessage', () => {
  it('生成包含地区/事项编码/事项名称/阶段的自包含确认消息', () => {
    const message = confirmMatterMessage(XIAN_MATTER)
    expect(message).toBe(
      '【群众操作：确认办理】\n' +
        '办理地区：西安市\n' +
        '事项编码：GJJ_RENT_WITHDRAWAL\n' +
        '事项名称：住房公积金租房提取\n' +
        '当前阶段：事项确认\n' +
        '请进入材料提交阶段，暂不调用材料核验工具。',
    )
  })

  it('不再只发送"确认办理"四个字（spec.md「确认办理消息不再只发送按钮文案」）', () => {
    const message = confirmMatterMessage(XIAN_MATTER)
    expect(message).not.toBe('确认办理')
    expect(message).not.toBeNull()
    expect(message!.length).toBeGreaterThan(4)
  })

  it.each([
    { ...XIAN_MATTER, region: undefined },
    { ...XIAN_MATTER, matterCode: '' },
    { ...XIAN_MATTER, matterName: null },
  ])('地区/事项编码/事项名称缺失时返回 null，不写死值掩盖 (%#)', (fields) => {
    expect(confirmMatterMessage(fields)).toBeNull()
  })
})

describe('materialCheckMessage', () => {
  it('完整材料包：消息包含材料包类型与核验阶段标识', () => {
    const message = materialCheckMessage({ ...XIAN_MATTER, materialPackage: 'complete' })
    expect(message).toBe(
      '【审核人员操作：核验材料】\n' +
        '办理地区：西安市\n' +
        '事项编码：GJJ_RENT_WITHDRAWAL\n' +
        '事项名称：住房公积金租房提取\n' +
        '材料包：完整材料包\n' +
        '当前阶段：材料核验\n' +
        '请调用材料核验工具并返回结构化结果。',
    )
  })

  it('异常材料包：材料包字段切换为"异常材料包"', () => {
    const message = materialCheckMessage({ ...XIAN_MATTER, materialPackage: 'incomplete' })
    expect(message).toContain('材料包：异常材料包')
  })

  it('地区/事项编码/事项名称缺失时返回 null', () => {
    expect(materialCheckMessage({ region: '', matterCode: 'X', matterName: 'Y', materialPackage: 'complete' })).toBeNull()
  })
})

describe('resubmitCompleteMessage', () => {
  it('固定使用完整材料包，标注"异常重试"阶段', () => {
    const message = resubmitCompleteMessage(XIAN_MATTER)
    expect(message).toBe(
      '【审核人员操作：材料核验（异常重试）】\n' +
        '办理地区：西安市\n' +
        '事项编码：GJJ_RENT_WITHDRAWAL\n' +
        '事项名称：住房公积金租房提取\n' +
        '材料包：完整材料包\n' +
        '当前阶段：材料核验（异常重试）\n' +
        '请使用完整材料包重新调用材料核验工具。',
    )
  })

  it('事项名称缺失时返回 null', () => {
    expect(resubmitCompleteMessage({ ...XIAN_MATTER, matterName: undefined })).toBeNull()
  })
})

describe('submitReviewMessage', () => {
  it('固定声明"材料核验结果：全部通过"与等待人工复核阶段', () => {
    const message = submitReviewMessage(XIAN_MATTER)
    expect(message).toBe(
      '【提交人工复核】\n' +
        '办理地区：西安市\n' +
        '事项编码：GJJ_RENT_WITHDRAWAL\n' +
        '事项名称：住房公积金租房提取\n' +
        '材料核验结果：全部通过\n' +
        '当前阶段：等待人工复核\n' +
        '请提交模拟申请（该工具已配置人工审批，需等待审核结果，不得提前声称受理成功）。',
    )
  })

  it('办理地区缺失时返回 null', () => {
    expect(submitReviewMessage({ ...XIAN_MATTER, region: undefined })).toBeNull()
  })
})
