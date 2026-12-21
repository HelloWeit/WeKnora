import { describe, expect, it } from 'vitest'
import { deriveTimeline } from '../deriveTimeline'
import { normalizeSseLog } from '../normalizeSse'
import {
  answerSse,
  applicationStatusPayload,
  approvalRequiredSse,
  approvalResolvedSse,
  completeSse,
  knowledgeSearchSse,
  materialCheckNeedsSupplementPayload,
  materialCheckPassedPayload,
  matterConfirmationPayload,
  sse,
  toolFailureSse,
  toolResultSse,
  userMsg,
} from './fixtures'

describe('deriveTimeline — 场景 A：完整材料成功受理', () => {
  it('依次渲染 matter_confirmation → material_check(passed) → application_status，且人工审核为已通过', () => {
    const log = [
      userMsg('我在西安缴存公积金，现在租房，想申请提取'),
      sse(knowledgeSearchSse('xian-only')),
      sse(answerSse('已为你检索到西安市住房公积金租房提取政策。')),
      sse(toolResultSse('match_government_matter', matterConfirmationPayload)),
      sse(completeSse()),
      userMsg('确认办理'),
      sse(toolResultSse('check_application_materials', materialCheckPassedPayload)),
      sse(completeSse()),
      userMsg('提交审核'),
      sse(approvalRequiredSse('pending-1')),
      sse(approvalResolvedSse('pending-1', { approved: true })),
      sse(toolResultSse('submit_demo_application', applicationStatusPayload)),
      sse(completeSse()),
    ]

    const events = normalizeSseLog(log)
    const derived = deriveTimeline(events, 'xian')

    expect(derived.latestMatter?.card.status).toBe('matched')
    expect(derived.overallMaterialStatus).toBe('passed')
    expect(derived.latestApplication?.receipt_no).toMatch(/^DEMO-/)
    expect(derived.humanReviewStatus).toBe('approved')

    // No lingering approval_pending / approval_resolved card once approved —
    // success is represented by the application_status MCP card (design.md D6).
    expect(derived.timeline.some((e) => e.kind === 'approval_pending')).toBe(false)
    expect(derived.timeline.some((e) => e.kind === 'approval_resolved')).toBe(false)

    const progressByKey = Object.fromEntries(derived.progress.map((p) => [p.key, p.status]))
    expect(progressByKey.matter_matched).toBe('done')
    expect(progressByKey.material_check).toBe('done')
    expect(progressByKey.human_review).toBe('done')
    expect(progressByKey.accepted).toBe('done')
  })
})

describe('deriveTimeline — 场景 B：材料异常阻断', () => {
  it('needs_supplement 时不进入人工审核，材料核验步骤展示为待处理', () => {
    const log = [
      userMsg('确认办理'),
      sse(toolResultSse('match_government_matter', matterConfirmationPayload)),
      sse(completeSse()),
      userMsg('请使用异常材料包核验材料'),
      sse(toolResultSse('check_application_materials', materialCheckNeedsSupplementPayload)),
      sse(completeSse()),
    ]

    const derived = deriveTimeline(normalizeSseLog(log), 'xian')

    expect(derived.overallMaterialStatus).toBe('needs_supplement')
    expect(derived.latestApplication).toBeNull()
    expect(derived.humanReviewStatus).toBe('none')

    const materialCard = derived.timeline.find((e) => e.kind === 'mcp_card' && e.cardType === 'material_check')
    expect(materialCard).toBeTruthy()
    if (materialCard?.kind === 'mcp_card') {
      expect(materialCard.payload.materials?.find((m) => m.name === '租金缴纳证明')?.status).toBe('missing')
      expect(materialCard.payload.materials?.find((m) => m.name === '无房证明')?.reason).toBe(
        '申请人信息与申报信息不一致',
      )
    }

    const progressByKey = Object.fromEntries(derived.progress.map((p) => [p.key, p.status]))
    expect(progressByKey.material_check).toBe('needs_supplement')
    expect(progressByKey.human_review).toBe('pending')
    expect(progressByKey.accepted).toBe('pending')
  })
})

describe('deriveTimeline — 审批终态区分（不得凭 Success=false 猜测）', () => {
  it('明确拒绝 → approval_rejected，不生成受理编号', () => {
    const log = [
      sse(toolResultSse('match_government_matter', matterConfirmationPayload)),
      sse(completeSse()),
      sse(approvalRequiredSse('p-reject')),
      sse(approvalResolvedSse('p-reject', { approved: false, reason: '材料与申报不一致' })),
      sse(completeSse()),
    ]
    const derived = deriveTimeline(normalizeSseLog(log))
    expect(derived.humanReviewStatus).toBe('rejected')
    expect(derived.latestApplication).toBeNull()
    const entry = derived.timeline.find((e) => e.kind === 'approval_resolved')
    expect(entry?.kind === 'approval_resolved' && entry.outcome).toBe('rejected')
  })

  it('超时 → timed_out，不归类为退回', () => {
    const log = [
      sse(approvalRequiredSse('p-timeout')),
      sse(approvalResolvedSse('p-timeout', { approved: false, timedOut: true, reason: 'approval timeout' })),
      sse(completeSse()),
    ]
    const derived = deriveTimeline(normalizeSseLog(log))
    expect(derived.humanReviewStatus).toBe('timed_out')
  })

  it('取消 → canceled，不归类为退回', () => {
    const log = [
      sse(approvalRequiredSse('p-cancel')),
      sse(approvalResolvedSse('p-cancel', { approved: false, canceled: true, reason: 'request canceled' })),
      sse(completeSse()),
    ]
    const derived = deriveTimeline(normalizeSseLog(log))
    expect(derived.humanReviewStatus).toBe('canceled')
  })

  it('审批事件与非受控工具（不是 submit_demo_application）的 tool_approval_required 会被过滤，不产生卡片', () => {
    const log = [sse(approvalRequiredSse('p-other', 'some_other_tool')), sse(completeSse())]
    const derived = deriveTimeline(normalizeSseLog(log))
    expect(derived.timeline.some((e) => e.kind === 'approval_pending')).toBe(false)
  })

  it('审核已通过但 submit_demo_application 执行失败 → exec_failed，不伪装成人工退回（实时 SSE 路径）', () => {
    const log = [
      sse(toolResultSse('match_government_matter', matterConfirmationPayload)),
      sse(completeSse()),
      sse(approvalRequiredSse('p-exec-fail')),
      sse(approvalResolvedSse('p-exec-fail', { approved: true })),
      sse(toolFailureSse('submit_demo_application', 'MCP tool call failed: connection reset')),
      sse(completeSse()),
    ]

    const derived = deriveTimeline(normalizeSseLog(log))

    expect(derived.humanReviewStatus).toBe('exec_failed')
    expect(derived.latestApplication).toBeNull()

    // Exactly one resolved card, carrying the exec_failed outcome — not
    // 'rejected', and no lingering approval_pending card either.
    expect(derived.timeline.some((e) => e.kind === 'approval_pending')).toBe(false)
    const resolved = derived.timeline.filter((e) => e.kind === 'approval_resolved')
    expect(resolved).toHaveLength(1)
    expect(resolved[0].kind === 'approval_resolved' && resolved[0].outcome).toBe('exec_failed')

    const progressByKey = Object.fromEntries(derived.progress.map((p) => [p.key, p.status]))
    expect(progressByKey.human_review).toBe('failed')
    expect(progressByKey.accepted).toBe('pending')
  })

  it('真实部署下 MCP 工具名带前缀（mcp_{service}_{tool}）时，exec_failed 判定依然生效', () => {
    // 回归测试：2026-08-20 对真实 Embed Channel 的联调发现，WeKnora 按
    // `internal/agent/tools/mcp_tool.go` MCPTool.Name() 把 MCP 工具注册成
    // `mcp_{sanitized_service_name}_{tool_name}`，不是 server.py 里声明的裸名。
    // 这次联调里 MCP 服务名为"公积金 MCP"，实测 tool_result.data.tool_name 是
    // "mcp__mcp_submit_demo_application"，不是 "submit_demo_application"——
    // 之前按裸名做精确匹配的版本在这种真实场景下完全不会触发 exec_failed。
    // tool_approval_required.data.mcp_tool_name 已确认（源码 event_data.go 的
    // 注释"name on MCP server"）在任何部署下都还是裸名，approvalRequiredSse()
    // 的默认值不用改。
    const REAL_REGISTERED_NAME = 'mcp__mcp_submit_demo_application'
    const log = [
      sse(approvalRequiredSse('p-real-name')),
      sse(approvalResolvedSse('p-real-name', { approved: true })),
      sse(toolFailureSse(REAL_REGISTERED_NAME, 'tool execution rejected by user')),
      sse(completeSse()),
    ]

    const derived = deriveTimeline(normalizeSseLog(log))

    expect(derived.humanReviewStatus).toBe('exec_failed')
    const resolved = derived.timeline.filter((e) => e.kind === 'approval_resolved')
    expect(resolved).toHaveLength(1)
    expect(resolved[0].kind === 'approval_resolved' && resolved[0].outcome).toBe('exec_failed')
  })

  it('审核已通过且 submit_demo_application 成功 → approved，且不受 exec_failed 分支影响', () => {
    const log = [
      sse(approvalRequiredSse('p-ok')),
      sse(approvalResolvedSse('p-ok', { approved: true })),
      sse(toolResultSse('submit_demo_application', applicationStatusPayload)),
      sse(completeSse()),
    ]
    const derived = deriveTimeline(normalizeSseLog(log))
    expect(derived.humanReviewStatus).toBe('approved')
    expect(derived.latestApplication?.receipt_no).toMatch(/^DEMO-/)
    expect(derived.timeline.some((e) => e.kind === 'approval_resolved')).toBe(false)
  })
})

describe('deriveTimeline — 结构化数据缺失时不渲染卡片', () => {
  it('只有自然语言回答、没有工具调用结果时不生成任何业务卡片', () => {
    const log = [userMsg('西安公积金提取需要什么材料？'), sse(answerSse('您好，请问您想咨询哪方面的政策？')), sse(completeSse())]
    const derived = deriveTimeline(normalizeSseLog(log))
    expect(derived.timeline.filter((e) => e.kind === 'mcp_card')).toHaveLength(0)
    expect(derived.timeline.filter((e) => e.kind === 'policy_reference')).toHaveLength(0)
  })
})

describe('deriveTimeline — policy_reference（引用派生卡片）', () => {
  it('knowledge_search 命中三地文档时，policy_reference 携带三条引用', () => {
    const derived = deriveTimeline(normalizeSseLog([sse(knowledgeSearchSse('unfiltered')), sse(completeSse())]), null)
    const ref = derived.timeline.find((e) => e.kind === 'policy_reference')
    expect(ref?.kind === 'policy_reference' && ref.items).toHaveLength(3)
  })

  it('带西安标签过滤后只命中西安一份文档（test-report.md §2.2(a) 真实对照实验）', () => {
    const derived = deriveTimeline(normalizeSseLog([sse(knowledgeSearchSse('xian-only')), sse(completeSse())]), 'xian')
    const ref = derived.timeline.find((e) => e.kind === 'policy_reference')
    expect(ref?.kind === 'policy_reference' && ref.items).toHaveLength(1)
    expect(ref?.kind === 'policy_reference' && ref.items[0].knowledgeTitle).toBe('西安市住房公积金提取政策')

    let progressByKey = Object.fromEntries(derived.progress.map((p) => [p.key, p.status]))
    expect(progressByKey.policy_check).toBe('awaiting_confirmation')

    const acknowledged = deriveTimeline(
      normalizeSseLog([sse(knowledgeSearchSse('xian-only')), sse(completeSse())]),
      'xian',
      true,
    )
    progressByKey = Object.fromEntries(acknowledged.progress.map((p) => [p.key, p.status]))
    expect(progressByKey.policy_check).toBe('done')
  })
})
