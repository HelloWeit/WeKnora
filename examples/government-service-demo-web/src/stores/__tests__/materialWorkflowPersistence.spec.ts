// design.md D2/D6，tasks.md 3.7/5.4：按 sessionId 隔离的 sessionStorage helper 本身
// 的读/写/清除行为，独立于 conversation.ts store 单测（那边覆盖的是 store 如何
// 使用这几个函数）。

import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearStoredMaterialWorkflow,
  persistMaterialWorkflow,
  readStoredMaterialWorkflow,
} from '../materialWorkflowPersistence'

class MemoryStorage {
  private store = new Map<string, string>()
  get length() {
    return this.store.size
  }
  clear(): void {
    this.store.clear()
  }
  getItem(key: string): string | null {
    return this.store.has(key) ? (this.store.get(key) as string) : null
  }
  key(index: number): string | null {
    return Array.from(this.store.keys())[index] ?? null
  }
  removeItem(key: string): void {
    this.store.delete(key)
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value)
  }
}

beforeEach(() => {
  vi.stubGlobal('sessionStorage', new MemoryStorage() as unknown as Storage)
})

describe('materialWorkflowPersistence', () => {
  it('未写入过时返回 null', () => {
    expect(readStoredMaterialWorkflow('sess-1')).toBeNull()
  })

  it('写入后可按同一 sessionId 原样读回', () => {
    const record = { package: 'complete' as const, displayText: '已提交 A：完整材料包', submittedAt: 123 }
    persistMaterialWorkflow('sess-1', { policyAcknowledged: true, confirmedMatterKey: 'card-1', materialSubmissionRecord: record })

    expect(readStoredMaterialWorkflow('sess-1')).toEqual({
      policyAcknowledged: true,
      confirmedMatterKey: 'card-1',
      materialSubmissionRecord: record,
    })
  })

  it('不同 sessionId 互不可见', () => {
    persistMaterialWorkflow('sess-a', { policyAcknowledged: false, confirmedMatterKey: 'card-a', materialSubmissionRecord: null })
    expect(readStoredMaterialWorkflow('sess-b')).toBeNull()
  })

  it('清除后同一 sessionId 读回 null', () => {
    persistMaterialWorkflow('sess-1', { policyAcknowledged: false, confirmedMatterKey: 'card-1', materialSubmissionRecord: null })
    clearStoredMaterialWorkflow('sess-1')
    expect(readStoredMaterialWorkflow('sess-1')).toBeNull()
  })

  it('sessionStorage 不可用时静默失败，不抛出异常', () => {
    vi.stubGlobal('sessionStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    } as unknown as Storage)

    expect(() => persistMaterialWorkflow('sess-1', { policyAcknowledged: false, confirmedMatterKey: null, materialSubmissionRecord: null })).not.toThrow()
    expect(readStoredMaterialWorkflow('sess-1')).toBeNull()
    expect(() => clearStoredMaterialWorkflow('sess-1')).not.toThrow()
  })
})
