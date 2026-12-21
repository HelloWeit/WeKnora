// 自包含指令消息模板（design.md D5/D9，tasks.md 4.1/8.2）：政策核对/确认办理/
// 核验材料/异常重试/提交人工复核这些关键动作，不再只发送 action.label 这样的短句——
// History_turns=5 时模型很容易在多轮之后忘记"这轮在说什么"，自包含指令把地区、
// 事项编码、事项名称、材料包等结构化字段直接写进消息正文，不依赖模型记忆。
//
// 这个文件本身不读任何 store，也不做任何格式以外的判断——调用方（conversation.ts）
// 负责从 derived.latestMatter 等结构化派生状态取值传进来，这样本文件可以脱离
// Vue/Pinia 独立单测。
//
// 契约：region / matterCode / matterName 任一缺失（undefined/null/空字符串）时，
// 模板函数返回 null；调用方负责据此决定"不发送 + 展示错误"，不得用写死值掩盖
// 状态缺失（design.md D5）。

import type { MaterialPackage } from '../types/protocol'

export interface MatterIdentityFields {
  region: string | null | undefined
  matterCode: string | null | undefined
  matterName: string | null | undefined
}

interface RequiredMatterIdentity {
  region: string
  matterCode: string
  matterName: string
}

function requireMatterIdentity(fields: MatterIdentityFields): RequiredMatterIdentity | null {
  const { region, matterCode, matterName } = fields
  if (!region || !matterCode || !matterName) return null
  return { region, matterCode, matterName }
}

const MATERIAL_PACKAGE_LABEL: Record<MaterialPackage, string> = {
  complete: '完整材料包',
  incomplete: '异常材料包',
}

/** design.md D9：政策回答后的显式群众核对，是事项匹配的唯一入口。 */
export function policyAcknowledgementMessage(fields: {
  region: string | null | undefined
  withdrawalReason: string | null | undefined
}): string | null {
  if (!fields.region || !fields.withdrawalReason) return null
  return `【群众操作：政策已核对】
办理地区：${fields.region}
提取情形：${fields.withdrawalReason}
当前阶段：政策核对完成
请进入事项匹配阶段，调用事项匹配工具。`
}

/** design.md D5 表格第一行："确认办理"（群众，matter_confirmation 卡片 confirm）。 */
export function confirmMatterMessage(fields: MatterIdentityFields): string | null {
  const f = requireMatterIdentity(fields)
  if (!f) return null
  return `【群众操作：确认办理】
办理地区：${f.region}
事项编码：${f.matterCode}
事项名称：${f.matterName}
当前阶段：事项确认
请进入材料提交阶段，暂不调用材料核验工具。`
}

/** design.md D5 表格第二行："审核人员核验材料"（D2 核验材料按钮）。 */
export function materialCheckMessage(
  fields: MatterIdentityFields & { materialPackage: MaterialPackage },
): string | null {
  const f = requireMatterIdentity(fields)
  if (!f) return null
  return `【审核人员操作：核验材料】
办理地区：${f.region}
事项编码：${f.matterCode}
事项名称：${f.matterName}
材料包：${MATERIAL_PACKAGE_LABEL[fields.materialPackage]}
当前阶段：材料核验
请调用材料核验工具并返回结构化结果。`
}

/** design.md D5 表格第三行："异常材料恢复重试"（D4 单一恢复按钮，固定使用完整材料包）。 */
export function resubmitCompleteMessage(fields: MatterIdentityFields): string | null {
  const f = requireMatterIdentity(fields)
  if (!f) return null
  return `【审核人员操作：材料核验（异常重试）】
办理地区：${f.region}
事项编码：${f.matterCode}
事项名称：${f.matterName}
材料包：完整材料包
当前阶段：材料核验（异常重试）
请使用完整材料包重新调用材料核验工具。`
}

/** design.md D5 表格第四行："提交人工复核"（沿用现有 material_check 通过卡片上的 submit_review 动作）。 */
export function submitReviewMessage(fields: MatterIdentityFields): string | null {
  const f = requireMatterIdentity(fields)
  if (!f) return null
  return `【提交人工复核】
办理地区：${f.region}
事项编码：${f.matterCode}
事项名称：${f.matterName}
材料核验结果：全部通过
当前阶段：等待人工复核
请提交模拟申请（该工具已配置人工审批，需等待审核结果，不得提前声称受理成功）。`
}
