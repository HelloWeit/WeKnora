// government-service-demo-web-polish tasks.md 5.2/5.4: conversation.ts 里新增的
// 材料工作流动作。最重要的一条断言在 `submitMaterialPackage` 那组——群众点击
// A/B 材料包按钮绝不能调用 startAgentChatStream / 打开 SSE 连接，这是本 change
// 里机制上最安全关键的一条规则（design.md D2）。

import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeConfig } from '../../config/runtimeConfig'
import {
  completeSse,
  answerSse,
  knowledgeSearchSse,
  materialCheckNeedsSupplementPayload,
  materialCheckPassedPayload,
  matterConfirmationPayload,
  toolResultSse,
} from '../../derivation/__tests__/fixtures'

const startAgentChatStreamMock = vi.fn()

vi.mock('../../api/agentChatStream', () => ({
  startAgentChatStream: (...args: unknown[]) => startAgentChatStreamMock(...(args as [unknown])),
}))

vi.mock('../../api/embedClient', () => ({
  exchangeEmbedToken: vi.fn(),
  createEmbedSession: vi.fn(),
  loadEmbedHistory: vi.fn(async () => []),
  resolveEmbedToolApproval: vi.fn(async () => {}),
  stopEmbedGeneration: vi.fn(async () => {}),
}))

// Imported after the mocks above so conversation.ts/session.ts pick up the mocked modules.
import { exchangeEmbedToken, createEmbedSession } from '../../api/embedClient'
import { useConversationStore } from '../conversation'
import { readStoredMaterialWorkflow } from '../materialWorkflowPersistence'
import { useSessionStore } from '../session'

type StartParams = {
  query: string
  onEvent: (res: ReturnType<typeof completeSse>) => void
  onError: (err: unknown) => void
  onDone: () => void
}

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

const fakeConfig: RuntimeConfig = {
  apiBaseUrl: 'http://demo.local',
  embedChannelId: 'ch-1',
  embedPublishToken: 'pub-tok',
  knowledgeBaseId: 'kb-1',
  regionTagIds: { xian: 'tag-xian', xianyang: 'tag-xianyang', yulin: 'tag-yulin' },
}

function bootstrapSession(sessionId: string) {
  const sessionStore = useSessionStore()
  sessionStore.config = fakeConfig
  sessionStore.sessionToken = 'token-1'
  sessionStore.sessionId = sessionId
  sessionStore.sessionSig = 'sig-1'
  return sessionStore
}

beforeEach(() => {
  vi.stubGlobal('sessionStorage', new MemoryStorage() as unknown as Storage)
  setActivePinia(createPinia())
  startAgentChatStreamMock.mockReset()
  // Default: the "stream" completes immediately with no events, so isStreaming
  // never gets stuck true between tests that don't care about its content.
  startAgentChatStreamMock.mockImplementation((params: StartParams) => {
    params.onDone()
    return () => {}
  })
})

function feedMatterConfirmation(conversationStore: ReturnType<typeof useConversationStore>) {
  // Downstream workflow tests start after the newly-required policy review gate.
  conversationStore.materialWorkflowUi.policyAcknowledged = true
  startAgentChatStreamMock.mockImplementationOnce((params: StartParams) => {
    params.onEvent(toolResultSse('match_government_matter', matterConfirmationPayload))
    params.onEvent(completeSse())
    params.onDone()
    return () => {}
  })
  conversationStore.sendMessage('我在西安租房，想把公积金取出来')
}

function feedPolicyAnswer(conversationStore: ReturnType<typeof useConversationStore>) {
  startAgentChatStreamMock.mockImplementationOnce((params: StartParams) => {
    params.onEvent(knowledgeSearchSse('xian-only'))
    params.onEvent(answerSse('请核对西安租房提取政策。'))
    params.onEvent(completeSse())
    params.onDone()
    return () => {}
  })
  conversationStore.sendMessage('我在西安缴存公积金，现在租房，想申请提取')
}

describe('confirmPolicyReview — 显式政策核对关口', () => {
  it('点击后保存确认状态并发送唯一事项匹配前缀', () => {
    bootstrapSession('sess-policy')
    const conversationStore = useConversationStore()
    feedPolicyAnswer(conversationStore)

    let sentQuery = ''
    startAgentChatStreamMock.mockImplementationOnce((params: StartParams) => {
      sentQuery = params.query
      params.onEvent(completeSse())
      params.onDone()
      return () => {}
    })

    conversationStore.confirmPolicyReview()

    expect(sentQuery).toContain('【群众操作：政策已核对】')
    expect(sentQuery).toContain('办理地区：西安市')
    expect(sentQuery).toContain('提取情形：租房提取')
    expect(conversationStore.materialWorkflowUi.policyAcknowledged).toBe(true)
    expect(readStoredMaterialWorkflow('sess-policy')?.policyAcknowledged).toBe(true)
  })

  it('普通“进行办理”不会改变前端政策核对状态', () => {
    bootstrapSession('sess-policy-natural-language')
    const conversationStore = useConversationStore()
    feedPolicyAnswer(conversationStore)

    conversationStore.sendMessage('进行办理')

    expect(conversationStore.materialWorkflowUi.policyAcknowledged).toBe(false)
  })
})

describe('submitMaterialPackage — 群众提交材料包绝不触发 Agent Chat/SSE', () => {
  it('不调用 startAgentChatStream，只产生本地提交记录', () => {
    bootstrapSession('sess-a')
    const conversationStore = useConversationStore()
    feedMatterConfirmation(conversationStore)
    startAgentChatStreamMock.mockClear()

    conversationStore.submitMaterialPackage('complete')

    expect(startAgentChatStreamMock).not.toHaveBeenCalled()
    expect(conversationStore.isStreaming).toBe(false)
    expect(conversationStore.materialWorkflowUi.materialSubmissionRecord).toMatchObject({
      package: 'complete',
      displayText: '已提交 A：完整材料包',
    })
    expect(conversationStore.derived.timeline.some((e) => e.kind === 'mcp_card' && e.cardType === 'material_check')).toBe(
      false,
    )
  })

  it('B 材料包记录展示文案为"已提交 B：异常材料包"', () => {
    bootstrapSession('sess-a2')
    const conversationStore = useConversationStore()
    conversationStore.submitMaterialPackage('incomplete')
    expect(conversationStore.materialWorkflowUi.materialSubmissionRecord?.displayText).toBe('已提交 B：异常材料包')
    expect(startAgentChatStreamMock).not.toHaveBeenCalled()
  })

  it('已有提交记录时重复提交不覆盖（幂等）', () => {
    bootstrapSession('sess-b')
    const conversationStore = useConversationStore()
    conversationStore.submitMaterialPackage('complete')
    const first = conversationStore.materialWorkflowUi.materialSubmissionRecord
    conversationStore.submitMaterialPackage('incomplete')
    expect(conversationStore.materialWorkflowUi.materialSubmissionRecord).toBe(first)
  })
})

describe('confirmMatter', () => {
  it('写入 confirmedMatterKey 并发送包含结构化字段的自包含确认消息', () => {
    bootstrapSession('sess-c')
    const conversationStore = useConversationStore()
    feedMatterConfirmation(conversationStore)

    let sentQuery = ''
    startAgentChatStreamMock.mockImplementationOnce((params: StartParams) => {
      sentQuery = params.query
      params.onEvent(completeSse())
      params.onDone()
      return () => {}
    })

    conversationStore.confirmMatter()

    expect(sentQuery).toContain('【群众操作：确认办理】')
    expect(sentQuery).toContain('办理地区：西安市')
    expect(sentQuery).toContain('事项编码：GJJ_RENT_WITHDRAWAL')
    expect(sentQuery).toContain('事项名称：住房公积金租房提取')
    expect(conversationStore.materialWorkflowUi.confirmedMatterKey).toBe(matterConfirmationPayload.card.id)
  })

  it('对同一事项重复点击不重复发送消息', () => {
    bootstrapSession('sess-c2')
    const conversationStore = useConversationStore()
    feedMatterConfirmation(conversationStore)
    conversationStore.confirmMatter()
    startAgentChatStreamMock.mockClear()

    conversationStore.confirmMatter()

    expect(startAgentChatStreamMock).not.toHaveBeenCalled()
  })
})

describe('triggerMaterialCheck', () => {
  it('发起核验期间 activeOperation=material_check，结果到达后清空', () => {
    bootstrapSession('sess-d')
    const conversationStore = useConversationStore()
    feedMatterConfirmation(conversationStore)
    conversationStore.submitMaterialPackage('incomplete')

    let observedDuringSend: string | null = 'unset'
    startAgentChatStreamMock.mockImplementationOnce((params: StartParams) => {
      observedDuringSend = conversationStore.materialWorkflowUi.activeOperation
      params.onEvent(toolResultSse('check_application_materials', materialCheckNeedsSupplementPayload))
      params.onEvent(completeSse())
      params.onDone()
      return () => {}
    })

    conversationStore.triggerMaterialCheck()

    expect(observedDuringSend).toBe('material_check')
    expect(conversationStore.materialWorkflowUi.activeOperation).toBeNull()
    expect(conversationStore.derived.overallMaterialStatus).toBe('needs_supplement')
  })

  it('请求失败时清空 activeOperation，原提交记录保持可核验（不清空）', () => {
    bootstrapSession('sess-e')
    const conversationStore = useConversationStore()
    feedMatterConfirmation(conversationStore)
    conversationStore.submitMaterialPackage('complete')

    startAgentChatStreamMock.mockImplementationOnce((params: StartParams) => {
      params.onError(new Error('network fail'))
      return () => {}
    })

    conversationStore.triggerMaterialCheck()

    expect(conversationStore.materialWorkflowUi.activeOperation).toBeNull()
    expect(conversationStore.derived.overallMaterialStatus).toBeNull()
    expect(conversationStore.materialWorkflowUi.materialSubmissionRecord).not.toBeNull()
  })

  it('没有材料提交记录时不发起请求', () => {
    bootstrapSession('sess-f')
    const conversationStore = useConversationStore()
    feedMatterConfirmation(conversationStore)
    startAgentChatStreamMock.mockClear()

    conversationStore.triggerMaterialCheck()

    expect(startAgentChatStreamMock).not.toHaveBeenCalled()
  })
})

describe('resubmitCompleteMaterialCheck — design.md D4 单一恢复动作', () => {
  it('固定以完整材料包重新核验，不依赖群众重新选择材料包', () => {
    bootstrapSession('sess-g')
    const conversationStore = useConversationStore()
    feedMatterConfirmation(conversationStore)
    conversationStore.submitMaterialPackage('incomplete')

    startAgentChatStreamMock.mockImplementationOnce((params: StartParams) => {
      expect(params.query).toContain('【审核人员操作：材料核验（异常重试）】')
      expect(params.query).toContain('材料包：完整材料包')
      params.onEvent(toolResultSse('check_application_materials', materialCheckPassedPayload))
      params.onEvent(completeSse())
      params.onDone()
      return () => {}
    })

    conversationStore.resubmitCompleteMaterialCheck()

    expect(conversationStore.derived.overallMaterialStatus).toBe('passed')
    expect(conversationStore.materialWorkflowUi.activeOperation).toBeNull()
  })
})

describe('Session 级持久化生命周期（design.md D6/spec「材料提交记录的刷新与重置生命周期」）', () => {
  it('新 Session 且无历史记录时 materialWorkflowUi 为空', () => {
    bootstrapSession('sess-h')
    const conversationStore = useConversationStore()
    expect(conversationStore.materialWorkflowUi).toEqual({
      policyAcknowledged: false,
      confirmedMatterKey: null,
      materialSubmissionRecord: null,
      activeOperation: null,
    })
  })

  it('同一 sessionId 刷新（重建 store）后恢复 confirmedMatterKey 与提交记录，activeOperation 恒为 null', () => {
    bootstrapSession('sess-i')
    let conversationStore = useConversationStore()
    feedMatterConfirmation(conversationStore)
    conversationStore.confirmMatter()
    conversationStore.submitMaterialPackage('complete')

    // 模拟刷新：新的 Pinia 实例，但同一个 sessionId。
    setActivePinia(createPinia())
    bootstrapSession('sess-i')
    conversationStore = useConversationStore()

    expect(conversationStore.materialWorkflowUi.policyAcknowledged).toBe(true)
    expect(conversationStore.materialWorkflowUi.confirmedMatterKey).toBe(matterConfirmationPayload.card.id)
    expect(conversationStore.materialWorkflowUi.materialSubmissionRecord?.package).toBe('complete')
    expect(conversationStore.materialWorkflowUi.activeOperation).toBeNull()
  })

  it('不同 sessionId 相互隔离', () => {
    bootstrapSession('sess-j1')
    let conversationStore = useConversationStore()
    feedMatterConfirmation(conversationStore)
    conversationStore.confirmMatter()

    setActivePinia(createPinia())
    bootstrapSession('sess-j2')
    conversationStore = useConversationStore()

    expect(conversationStore.materialWorkflowUi.confirmedMatterKey).toBeNull()
    expect(conversationStore.materialWorkflowUi.materialSubmissionRecord).toBeNull()
  })

  it('材料核验结果到达后提交记录仍保留展示，服务端结构化结果优先决定 overallMaterialStatus', () => {
    bootstrapSession('sess-k')
    const conversationStore = useConversationStore()
    feedMatterConfirmation(conversationStore)
    conversationStore.confirmMatter()
    conversationStore.submitMaterialPackage('complete')

    startAgentChatStreamMock.mockImplementationOnce((params: StartParams) => {
      params.onEvent(toolResultSse('check_application_materials', materialCheckPassedPayload))
      params.onEvent(completeSse())
      params.onDone()
      return () => {}
    })
    conversationStore.triggerMaterialCheck()

    expect(conversationStore.derived.overallMaterialStatus).toBe('passed')
    expect(conversationStore.materialWorkflowUi.materialSubmissionRecord).not.toBeNull()
  })

  it('重置演示会话清除 confirmedMatterKey/materialSubmissionRecord 并清空旧 Session 的 sessionStorage 记录', async () => {
    bootstrapSession('sess-l')
    const conversationStore = useConversationStore()
    const sessionStore = useSessionStore()
    feedMatterConfirmation(conversationStore)
    conversationStore.confirmMatter()
    conversationStore.submitMaterialPackage('complete')

    expect(readStoredMaterialWorkflow('sess-l')).not.toBeNull()

    vi.mocked(exchangeEmbedToken).mockResolvedValue({ sessionToken: 'tok-2', expiresIn: 3600 })
    vi.mocked(createEmbedSession).mockResolvedValue({ sessionId: 'sess-l-new', sig: 'sig-2' })

    await conversationStore.resetConversation()

    expect(conversationStore.materialWorkflowUi).toEqual({
      policyAcknowledged: false,
      confirmedMatterKey: null,
      materialSubmissionRecord: null,
      activeOperation: null,
    })
    expect(readStoredMaterialWorkflow('sess-l')).toBeNull()
    expect(sessionStore.sessionId).toBe('sess-l-new')
  })
})
