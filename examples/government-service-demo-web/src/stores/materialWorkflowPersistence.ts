// materialWorkflowUi 的 Session 级持久化（design.md D2/D6/spec「材料提交记录的
// 刷新与重置生命周期」，tasks.md 3.7/8.3）。只持久化 policyAcknowledged、
// confirmedMatterKey 与 materialSubmissionRecord —— 这些是服务端历史无法
// 可靠表达的本地群众操作记录。
// `activeOperation` 只是当前页面内的请求级标记，刷新后不存在真实的在途请求，
// 因此永远不持久化、水合时永远置回 null（由 conversation.ts 负责）。
//
// 按 Embed sessionId（不是 embedChannelId）隔离，镜像 api/sessionPersistence.ts
// 的 try/catch 容错写法：换 Session（含"重置演示会话"）必须拿到全新的空工作流
// 状态，同一 Session 内刷新则要恢复。

import type { MaterialSubmissionRecord } from '../types/materialWorkflow'

export interface StoredMaterialWorkflow {
  policyAcknowledged: boolean
  confirmedMatterKey: string | null
  materialSubmissionRecord: MaterialSubmissionRecord | null
}

function storageKey(sessionId: string): string {
  return `gov-demo-web:material-workflow:${sessionId}`
}

export function readStoredMaterialWorkflow(sessionId: string): StoredMaterialWorkflow | null {
  try {
    const raw = sessionStorage.getItem(storageKey(sessionId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredMaterialWorkflow>
    return {
      policyAcknowledged: parsed.policyAcknowledged ?? false,
      confirmedMatterKey: parsed.confirmedMatterKey ?? null,
      materialSubmissionRecord: parsed.materialSubmissionRecord ?? null,
    }
  } catch {
    return null
  }
}

export function persistMaterialWorkflow(sessionId: string, data: StoredMaterialWorkflow): void {
  try {
    sessionStorage.setItem(storageKey(sessionId), JSON.stringify(data))
  } catch {
    // sessionStorage unavailable (e.g. private mode) — record just won't survive a refresh.
  }
}

export function clearStoredMaterialWorkflow(sessionId: string): void {
  try {
    sessionStorage.removeItem(storageKey(sessionId))
  } catch {
    // ignore
  }
}
