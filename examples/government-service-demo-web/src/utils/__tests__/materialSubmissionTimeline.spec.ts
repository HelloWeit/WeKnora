import { describe, expect, it } from 'vitest'
import type { TimelineEntry } from '../../derivation/types'
import type { MaterialSubmissionRecord } from '../../types/materialWorkflow'
import { mergeMaterialSubmissionRecord } from '../materialSubmissionTimeline'

const record: MaterialSubmissionRecord = {
  package: 'complete',
  displayText: '已提交 A：完整材料包',
  submittedAt: 123,
}

function user(entryId: string, content: string): TimelineEntry {
  return { kind: 'user_message', entryId, content }
}

describe('mergeMaterialSubmissionRecord', () => {
  it('提交后在当前时间线末尾显示群众本地记录', () => {
    const entries = [user('matter', '【群众操作：确认办理】')]

    const merged = mergeMaterialSubmissionRecord(entries, record)

    expect(merged).toHaveLength(2)
    expect(merged[1]).toMatchObject({ kind: 'user_message', content: '已提交 A：完整材料包' })
  })

  it('后续核验请求到达后仍把提交记录保留在核验操作之前', () => {
    const entries = [
      user('matter', '【群众操作：确认办理】'),
      user('check', '【审核人员操作：核验材料】\n材料包：完整材料包'),
      {
        kind: 'mcp_card',
        entryId: 'material-result',
        cardType: 'material_check',
        payload: { card: { id: 'material-result', type: 'material_check', title: '材料核验' } },
      } as TimelineEntry,
    ]

    const merged = mergeMaterialSubmissionRecord(entries, record)

    expect(merged.map((entry) => entry.entryId)).toEqual([
      'matter',
      'local-material-submission-123',
      'check',
      'material-result',
    ])
  })

  it('刷新恢复时不重复插入已经存在的同文案记录', () => {
    const entries = [user('persisted', record.displayText)]

    expect(mergeMaterialSubmissionRecord(entries, record)).toBe(entries)
  })
})
