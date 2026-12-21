// weknora.gov-demo/v1 协议类型（design.md D4，事实来源 examples/government-service-mcp/server.py）。
// 仅新增可选字段，不改写 spike 阶段已有字段语义。

export const DEMO_PROTOCOL_SCHEMA = 'weknora.gov-demo/v1' as const

export interface DemoCardField {
  label: string
  value: string
}

export type DemoCardActionKind =
  | 'confirm'
  | 'cancel'
  | 'info'
  | 'submit_review'
  | 'resupply'
  | 'retry_check'
  | 'resubmit_complete'

/** `check_application_materials` 的材料包参数值（government-service-demo-web-polish
 * design.md D9/tasks 3.9：从原 `stores/demoControl.ts` 迁移到协议类型模块，
 * 因为它本质上是 MCP 工具参数枚举，不是 UI-only 概念）。 */
export type MaterialPackage = 'complete' | 'incomplete'

export interface DemoCardAction {
  id: string
  label: string
  kind: DemoCardActionKind
}

export type McpCardType = 'matter_confirmation' | 'material_check' | 'application_status'

export interface DemoCard {
  id: string
  type: McpCardType
  title: string
  status: string
  fields: DemoCardField[]
  actions: DemoCardAction[]
}

export type MaterialStatus = 'passed' | 'missing' | 'failed'

export interface MaterialItem {
  name: string
  status: MaterialStatus
  reason?: string
}

export type OverallMaterialStatus = 'passed' | 'needs_supplement' | 'invalid_package' | string

/** Raw payload parsed from a content_item's `text` field (MCP tool result). */
export interface DemoProtocolPayload {
  schema: typeof DEMO_PROTOCOL_SCHEMA
  demo: true
  summary: string
  card: DemoCard
  next_step?: string
  // matter_confirmation
  matter_code?: string
  matter_name?: string
  region?: string
  confidence?: string
  // material_check
  materials?: MaterialItem[]
  overall_status?: OverallMaterialStatus
  // application_status
  application_id?: string
  receipt_no?: string
  status?: string
  notice?: string
}

export function isDemoProtocolPayload(value: unknown): value is DemoProtocolPayload {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (
    v.schema === DEMO_PROTOCOL_SCHEMA &&
    v.demo === true &&
    typeof v.summary === 'string' &&
    !!v.card &&
    typeof v.card === 'object'
  )
}
