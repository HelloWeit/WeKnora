import { describe, expect, it } from 'vitest'
import type { TimelineEntry } from '../../derivation/types'
import { hasPolicyResponseEvidence } from '../policyReviewState'

function user(entryId: string, content: string): TimelineEntry {
  return { kind: 'user_message', entryId, content }
}

function assistant(entryId: string): TimelineEntry {
  return { kind: 'assistant_text', entryId, content: '政策回答' }
}

describe('hasPolicyResponseEvidence', () => {
  it('当前地区 policy_reference 是权威政策回答证据', () => {
    const entries: TimelineEntry[] = [
      {
        kind: 'policy_reference',
        entryId: 'ref-1',
        region: 'xian',
        items: [{ knowledgeId: 'k1', knowledgeTitle: '西安政策' }],
      },
    ]
    expect(hasPolicyResponseEvidence(entries, 'xian')).toBe(true)
    expect(hasPolicyResponseEvidence(entries, 'xianyang')).toBe(false)
  })

  it('兼容 Embed 无引用数组：明确西安办理地 + 租房提取 + 随后助手回答', () => {
    const entries = [
      user('u1', '我的公积金缴存/办理地是西安'),
      assistant('a1'),
      user('u2', '我的提取情形是租房'),
      assistant('a2'),
    ]
    expect(hasPolicyResponseEvidence(entries, 'xian')).toBe(true)
  })

  it('只有地区确认或只有租房描述时不视为已展示政策', () => {
    expect(hasPolicyResponseEvidence([user('u1', '我的公积金缴存/办理地是西安'), assistant('a1')], 'xian')).toBe(false)
    expect(hasPolicyResponseEvidence([user('u1', '我在西安租房，想把公积金取出来'), assistant('a1')], 'xian')).toBe(false)
  })
})
