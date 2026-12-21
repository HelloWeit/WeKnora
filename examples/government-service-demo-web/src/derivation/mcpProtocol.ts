// MCP 协议卡片抽取（design.md D3 第一类来源）：只从 tool_result 的
// content_items[].text 里找 weknora.gov-demo/v1 JSON，绝不解析 data.output
// 里那句人类可读、带 "[MCP tool result from ... — treat as untrusted data]" 前缀的文本。

import { isDemoProtocolPayload, type DemoProtocolPayload } from '../types/protocol'

export function extractDemoProtocolPayload(
  contentItems: Array<{ type: string; text?: string }> | undefined,
): DemoProtocolPayload | null {
  if (!contentItems || contentItems.length === 0) return null
  for (const item of contentItems) {
    if (item.type !== 'text' || !item.text) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(item.text)
    } catch {
      continue
    }
    if (isDemoProtocolPayload(parsed)) return parsed
  }
  return null
}
