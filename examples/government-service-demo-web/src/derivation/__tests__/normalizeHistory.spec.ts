import { describe, expect, it } from 'vitest'
import { deriveTimeline } from '../deriveTimeline'
import { normalizeHistoryMessages } from '../normalizeHistory'
import type { HistoryMessage } from '../../types/history'
import { applicationStatusPayload, matterConfirmationPayload } from './fixtures'

// 固件形状事实来源：test-report.md §2.2(b)(c)（GET .../messages/:session_id/load
// 返回数组本身；agent_steps 只在 is_completed=true 时存在；pending 时既无
// agent_steps 也没有可用于恢复的 pending_id）。

describe('normalizeHistoryMessages — 已完成轮次完整恢复', () => {
  it('成功受理：从 agent_steps 的 tool_calls 里重建 matter_confirmation + application_status', () => {
    const messages: HistoryMessage[] = [
      { role: 'user', content: '我在西安缴存公积金，现在租房，想申请提取', is_completed: true },
      {
        role: 'assistant',
        content: '已为你匹配到西安市住房公积金租房提取，并完成模拟受理。',
        is_completed: true,
        agent_steps: [
          {
            iteration: 0,
            tool_calls: [
              {
                id: 'call-1',
                name: 'match_government_matter',
                result: { success: true, data: { tool_name: 'match_government_matter', success: true, content_items: [{ type: 'text', text: JSON.stringify(matterConfirmationPayload) }] } },
              },
              {
                id: 'call-2',
                name: 'submit_demo_application',
                result: { success: true, data: { tool_name: 'submit_demo_application', success: true, content_items: [{ type: 'text', text: JSON.stringify(applicationStatusPayload) }] } },
              },
            ],
            timestamp: '2026-08-19T10:00:00Z',
          },
        ],
        agent_duration_ms: 4200,
        agent_id: 'agent-1',
      },
    ]

    const derived = deriveTimeline(normalizeHistoryMessages(messages))
    expect(derived.latestMatter?.card.status).toBe('matched')
    expect(derived.latestApplication?.receipt_no).toMatch(/^DEMO-/)
    expect(derived.timeline.some((e) => e.kind === 'pending_unrecoverable')).toBe(false)
  })

  it('明确拒绝：submit_demo_application 失败且 error 不是超时/取消的固定字符串 → approval_resolved(rejected)', () => {
    const messages: HistoryMessage[] = [
      { role: 'user', content: '提交审核', is_completed: true },
      {
        role: 'assistant',
        content: '很抱歉，本次申请未通过人工复核。',
        is_completed: true,
        agent_steps: [
          {
            iteration: 0,
            tool_calls: [
              {
                id: 'call-3',
                name: 'submit_demo_application',
                result: { success: false, error: '材料与申报信息不一致' },
              },
            ],
            timestamp: '2026-08-19T10:05:00Z',
          },
        ],
        agent_duration_ms: 1200,
        agent_id: 'agent-1',
      },
    ]
    const derived = deriveTimeline(normalizeHistoryMessages(messages))
    expect(derived.humanReviewStatus).toBe('rejected')
    expect(derived.latestApplication).toBeNull()
  })

  it('审核通过但工具执行失败（无 error 文本）→ exec_failed，不降级成 rejected', () => {
    const messages: HistoryMessage[] = [
      {
        role: 'assistant',
        content: '模拟提交执行失败。',
        is_completed: true,
        agent_steps: [
          {
            iteration: 0,
            tool_calls: [{ id: 'call-5', name: 'submit_demo_application', result: { success: false, error: '' } }],
            timestamp: '2026-08-19T10:15:00Z',
          },
        ],
      },
    ]
    const derived = deriveTimeline(normalizeHistoryMessages(messages))
    expect(derived.humanReviewStatus).toBe('exec_failed')
    const resolved = derived.timeline.find((e) => e.kind === 'approval_resolved')
    expect(resolved?.kind === 'approval_resolved' && resolved.outcome).toBe('exec_failed')
  })

  it('真实部署下 tool_calls[].name 带 MCP 前缀（mcp_{service}_submit_demo_application）时，exec_failed 判定依然生效', () => {
    // 回归测试，同 deriveTimeline.spec.ts 里的对应用例：2026-08-20 真实联调
    // 发现 agent_steps[].tool_calls[].name 对 MCP 工具是 WeKnora 派生的注册名
    // （mcp_{sanitized_service_name}_{tool_name}），不是 server.py 里的裸名。
    const messages: HistoryMessage[] = [
      {
        role: 'assistant',
        content: '模拟提交执行失败。',
        is_completed: true,
        agent_steps: [
          {
            iteration: 0,
            tool_calls: [{ id: 'call-6', name: 'mcp__mcp_submit_demo_application', result: { success: false, error: '' } }],
            timestamp: '2026-08-20T10:15:00Z',
          },
        ],
      },
    ]
    const derived = deriveTimeline(normalizeHistoryMessages(messages))
    expect(derived.humanReviewStatus).toBe('exec_failed')
    const resolved = derived.timeline.find((e) => e.kind === 'approval_resolved')
    expect(resolved?.kind === 'approval_resolved' && resolved.outcome).toBe('exec_failed')
  })

  it('超时：error === "approval timeout"（gate.go 固定字面量）→ timed_out，不误判为拒绝', () => {
    const messages: HistoryMessage[] = [
      {
        role: 'assistant',
        content: '复核超时，未生成受理编号。',
        is_completed: true,
        agent_steps: [
          {
            iteration: 0,
            tool_calls: [{ id: 'call-4', name: 'submit_demo_application', result: { success: false, error: 'approval timeout' } }],
            timestamp: '2026-08-19T10:10:00Z',
          },
        ],
      },
    ]
    const derived = deriveTimeline(normalizeHistoryMessages(messages))
    expect(derived.humanReviewStatus).toBe('timed_out')
  })
})

describe('normalizeHistoryMessages — pending 未解决时的诚实降级（design.md D6/D10）', () => {
  it('is_completed=false 且没有 agent_steps 字段 → pending_unrecoverable，不重建可操作的审批卡', () => {
    const messages: HistoryMessage[] = [
      { role: 'user', content: '提交审核', is_completed: true },
      { role: 'assistant', content: '', is_completed: false },
    ]
    const derived = deriveTimeline(normalizeHistoryMessages(messages))
    expect(derived.timeline.some((e) => e.kind === 'pending_unrecoverable')).toBe(true)
    expect(derived.timeline.some((e) => e.kind === 'approval_pending')).toBe(false)
  })
})
