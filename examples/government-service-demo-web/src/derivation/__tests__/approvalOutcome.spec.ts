import { describe, expect, it } from 'vitest'
import { deriveApprovalOutcomeFromToolResult } from '../approvalOutcome'

// gate.go 固定字面量（internal/agent/approval/gate.go:407/413）：
//   Decision{Approved:false, Reason:"approval timeout", TimedOut:true}
//   Decision{Approved:false, Reason:"request canceled", ContextCanceled:true}

describe('deriveApprovalOutcomeFromToolResult', () => {
  it('success=true → approved', () => {
    expect(deriveApprovalOutcomeFromToolResult({ success: true }).outcome).toBe('approved')
  })

  it('error === "approval timeout" → timed_out', () => {
    expect(deriveApprovalOutcomeFromToolResult({ success: false, error: 'approval timeout' }).outcome).toBe(
      'timed_out',
    )
  })

  it('error === "request canceled" → canceled', () => {
    expect(deriveApprovalOutcomeFromToolResult({ success: false, error: 'request canceled' }).outcome).toBe(
      'canceled',
    )
  })

  it('自定义拒绝理由 → rejected，且保留原因文本', () => {
    const result = deriveApprovalOutcomeFromToolResult({ success: false, error: '材料与申报信息不一致' })
    expect(result.outcome).toBe('rejected')
    expect(result.reason).toBe('材料与申报信息不一致')
  })

  it('mcp_tool.go 的默认拒绝文案 → rejected', () => {
    expect(
      deriveApprovalOutcomeFromToolResult({ success: false, error: 'tool execution rejected by user' }).outcome,
    ).toBe('rejected')
  })

  it('没有 error 文本 → exec_failed（防御性兜底）', () => {
    expect(deriveApprovalOutcomeFromToolResult({ success: false }).outcome).toBe('exec_failed')
  })
})
