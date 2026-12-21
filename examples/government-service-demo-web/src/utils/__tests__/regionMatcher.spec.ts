import { describe, expect, it } from 'vitest'
import { matchConfirmedRegion } from '../regionMatcher'

// 每条用例都能追溯到 spec.md「地区与提取情形澄清对话流」的 Scenario 或
// prompts.md「配置验收」里的例句，不是随意编造的输入。

describe('matchConfirmedRegion — 不得确认地区的表达', () => {
  it('"我在西安租房"：纯居住地表达，不确认', () => {
    expect(matchConfirmedRegion('我在西安租房')).toBeNull()
  })

  it('"我住在咸阳"：纯居住地表达，不确认', () => {
    expect(matchConfirmedRegion('我住在咸阳')).toBeNull()
  })

  it('"房子在榆林"：纯居住地表达，不确认', () => {
    expect(matchConfirmedRegion('房子在榆林')).toBeNull()
  })

  it('"我在西安租房，想把公积金取出来"：即使同句提到公积金，居住地表达仍不确认（prompts.md 配置验收要求先追问）', () => {
    expect(matchConfirmedRegion('我在西安租房，想把公积金取出来')).toBeNull()
  })

  it('"我想提取公积金"：地区都不明确，不确认', () => {
    expect(matchConfirmedRegion('我想提取公积金')).toBeNull()
  })

  it('同时出现多个地区：歧义，不确认', () => {
    expect(matchConfirmedRegion('西安和咸阳的公积金政策有什么区别？')).toBeNull()
  })
})

describe('matchConfirmedRegion — 确认地区的表达', () => {
  it('"我想提取西安公积金"：确认西安（prompts.md 明确允许，此处只确认地区，不确认提取情形）', () => {
    expect(matchConfirmedRegion('我想提取西安公积金')).toBe('xian')
  })

  it('"我在西安缴存公积金，现在租房，想申请提取"：确认西安', () => {
    expect(matchConfirmedRegion('我在西安缴存公积金，现在租房，想申请提取')).toBe('xian')
  })

  it('"西安公积金"：城市与公积金紧邻，确认西安', () => {
    expect(matchConfirmedRegion('西安公积金')).toBe('xian')
  })

  it('"公积金办理地是西安"：确认西安', () => {
    expect(matchConfirmedRegion('公积金办理地是西安')).toBe('xian')
  })

  it('快捷项文案"我的公积金缴存/办理地是西安"：确认西安', () => {
    expect(matchConfirmedRegion('我的公积金缴存/办理地是西安')).toBe('xian')
  })

  it('"我的公积金缴存/办理地是咸阳"：确认咸阳', () => {
    expect(matchConfirmedRegion('我的公积金缴存/办理地是咸阳')).toBe('xianyang')
  })

  it('"我的公积金缴存/办理地是榆林"：确认榆林', () => {
    expect(matchConfirmedRegion('我的公积金缴存/办理地是榆林')).toBe('yulin')
  })
})
