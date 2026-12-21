// 卡片按钮 → 对话消息（design.md D9）。除审批按钮和 government-service-demo-web-polish
// design.md D5 收拢的 confirm/submit_review/resubmit_complete 三类关键动作外
// （这三类改由 conversation.ts 经 utils/actionMessages.ts 的自包含模板发送），
// 其余卡片动作仍然翻译成一条自然语言用户消息经 Embed Agent Chat 转达给 Agent。
//
// MCP 协议卡片的 action.label 本身已经是面向用户的中文短语（如"切换到演示事项后
// 重试"），直接把 label 作为消息文本发送——既贴合 D9 的转译语义，也不需要为每个
// card.type/action.kind 维护一张重复的映射表。

import type { DemoCardAction } from '../types/protocol'

export function cardActionToMessage(action: DemoCardAction): string {
  return action.label
}

export function withdrawalReasonMessage(reason: '租房' | '购房' | '偿还住房贷款' | '离退休' | '其他'): string {
  return `我的提取情形是${reason}`
}
