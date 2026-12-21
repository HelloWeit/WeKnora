// 会话主状态（design.md D3/D9/D10）：把「历史回放事件」与「本标签页内新产生的实时
// SSE 事件」拼成同一个归一化事件序列，交给唯一一份 deriveTimeline 计算派生状态——
// 实时更新和刷新恢复因此天然保持一致，不需要维护两套状态机。
//
// government-service-demo-web-polish design.md D2/D5/D6 在此基础上新增一个聚合的
// 前端 UI 工作流对象 `materialWorkflowUi`：群众"确认办理"写入的事项标识、群众提交
// 的材料包记录（本地展示用，从不发消息/不开 SSE）、以及当前由哪个确定性按钮发起
// 了核验请求。它不是第二套业务状态机——所有业务结果仍然只来自 `derived`
// （DerivedState）。

import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { startAgentChatStream } from '../api/agentChatStream'
import { loadEmbedHistory, resolveEmbedToolApproval, stopEmbedGeneration } from '../api/embedClient'
import { deriveTimeline } from '../derivation/deriveTimeline'
import { normalizeHistoryMessages } from '../derivation/normalizeHistory'
import { normalizeSseLog, type SseLogEntry } from '../derivation/normalizeSse'
import type { NormalizedEvent } from '../derivation/types'
import type { DemoCardAction, MaterialPackage } from '../types/protocol'
import { emptyMaterialWorkflowUi, type MaterialWorkflowUi } from '../types/materialWorkflow'
import {
  confirmMatterMessage,
  materialCheckMessage,
  policyAcknowledgementMessage,
  resubmitCompleteMessage,
  submitReviewMessage,
} from '../utils/actionMessages'
import { cardActionToMessage } from '../utils/cardMessageTranslation'
import { hasPolicyResponseEvidence } from '../utils/policyReviewState'
import {
  clearStoredMaterialWorkflow,
  persistMaterialWorkflow,
  readStoredMaterialWorkflow,
} from './materialWorkflowPersistence'
import { useRegionStore } from './region'
import { useSessionStore } from './session'

export const useConversationStore = defineStore('conversation', () => {
  const sessionStore = useSessionStore()
  const regionStore = useRegionStore()

  const historyEvents = ref<NormalizedEvent[]>([])
  const liveLog = ref<SseLogEntry[]>([])
  const historyLoading = ref(false)
  const historyError = ref<string | null>(null)
  const isStreaming = ref(false)
  const streamError = ref<string | null>(null)
  const currentAssistantMessageId = ref<string | null>(null)

  /** government-service-demo-web-polish design.md D6: the ONE aggregate UI
   * workflow object. `confirmedMatterKey`/`materialSubmissionRecord` are
   * Session-persisted (see watch() below); `activeOperation` never is. */
  const materialWorkflowUi = ref<MaterialWorkflowUi>(emptyMaterialWorkflowUi())

  let abortStream: (() => void) | null = null

  const derived = computed(() => {
    const liveEvents = normalizeSseLog(liveLog.value)
    return deriveTimeline(
      [...historyEvents.value, ...liveEvents],
      regionStore.region,
      materialWorkflowUi.value.policyAcknowledged,
    )
  })

  /** Hydrates materialWorkflowUi whenever the Embed sessionId (re)appears or
   * changes — mirrors how session.ts/App.vue already treat sessionId as the
   * one signal for "this is a (possibly new) session". Runs on first
   * bootstrap too (immediate: true), and again after resetConversation()
   * mints a fresh session — at which point there is no stored record for the
   * new id, so this naturally resolves to an empty workflow. */
  watch(
    () => sessionStore.sessionId,
    (sid) => {
      if (!sid) return
      const stored = readStoredMaterialWorkflow(sid)
      materialWorkflowUi.value = {
        policyAcknowledged: stored?.policyAcknowledged ?? false,
        confirmedMatterKey: stored?.confirmedMatterKey ?? null,
        materialSubmissionRecord: stored?.materialSubmissionRecord ?? null,
        activeOperation: null,
      }
    },
    { immediate: true },
  )

  function persistWorkflow(): void {
    const sid = sessionStore.sessionId
    if (!sid) return
    persistMaterialWorkflow(sid, {
      policyAcknowledged: materialWorkflowUi.value.policyAcknowledged,
      confirmedMatterKey: materialWorkflowUi.value.confirmedMatterKey,
      materialSubmissionRecord: materialWorkflowUi.value.materialSubmissionRecord,
    })
  }

  /** Clears the request-level `activeOperation` marker whenever the current
   * stream ends — on success (a matching material_check result has already
   * landed in `derived` by this point), on error, or on early stop. Reusing
   * this single spot (instead of a second "did material_check land" watcher)
   * is what keeps the D2 "失败或提前结束时恢复可核验态" behavior automatic:
   * once activeOperation clears, isActionAvailable/MaterialVerificationControl
   * fall back to whatever `derived.overallMaterialStatus` says. */
  function clearActiveOperation(): void {
    if (materialWorkflowUi.value.activeOperation !== null) {
      materialWorkflowUi.value = { ...materialWorkflowUi.value, activeOperation: null }
    }
  }

  async function loadHistory(): Promise<void> {
    const cfg = sessionStore.config
    if (!cfg || !sessionStore.bootstrapped) return
    historyLoading.value = true
    historyError.value = null
    try {
      const messages = await loadEmbedHistory(
        cfg.apiBaseUrl,
        cfg.embedChannelId,
        sessionStore.sessionToken,
        sessionStore.sessionId,
        sessionStore.sessionSig,
      )
      historyEvents.value = normalizeHistoryMessages(messages)
    } catch (err) {
      historyError.value = err instanceof Error ? err.message : String(err)
    } finally {
      historyLoading.value = false
    }
  }

  function sendMessage(query: string): void {
    const cfg = sessionStore.config
    if (!cfg || !sessionStore.bootstrapped || isStreaming.value || !query.trim()) return

    // design.md D7: raw user text can itself confirm a region (deterministic keyword match).
    regionStore.tryConfirmFromUserText(query)

    liveLog.value.push({ kind: 'user_message', content: query })
    isStreaming.value = true
    streamError.value = null

    const mentionedItems = regionStore.buildMentionedItems(cfg)

    abortStream = startAgentChatStream({
      apiBaseUrl: cfg.apiBaseUrl,
      channelId: cfg.embedChannelId,
      sessionToken: sessionStore.sessionToken,
      sessionId: sessionStore.sessionId,
      sessionSig: sessionStore.sessionSig,
      query,
      mentionedItems,
      onEvent: (res) => {
        if (res.assistant_message_id) currentAssistantMessageId.value = res.assistant_message_id
        liveLog.value.push({ kind: 'sse', response: res })
        if (res.response_type === 'complete') {
          isStreaming.value = false
          clearActiveOperation()
        }
      },
      onError: (err) => {
        streamError.value = err instanceof Error ? err.message : String(err)
        isStreaming.value = false
        clearActiveOperation()
      },
      onDone: () => {
        isStreaming.value = false
        clearActiveOperation()
      },
    })
  }

  /** design.md D5/D6 「确认办理」：群众点击当前 latestMatter 卡片的"确认办理"。
   * Only ever meaningful for the current latest matter card — isActionAvailable
   * already restricts the clickable button to that card, so no card is passed
   * in; the identity written to `confirmedMatterKey` is always
   * `derived.latestMatter.card.id`. */
  function confirmMatter(): void {
    if (isStreaming.value) return
    if (!materialWorkflowUi.value.policyAcknowledged) return
    const matter = derived.value.latestMatter
    if (!matter) return
    if (materialWorkflowUi.value.confirmedMatterKey === matter.card.id) return

    const message = confirmMatterMessage({
      region: matter.region,
      matterCode: matter.matter_code,
      matterName: matter.matter_name,
    })
    if (message == null) {
      // design.md D5: missing region/matter_code/matter_name must surface as an
      // error, never be papered over with a hardcoded value.
      streamError.value = '事项信息不完整（缺少地区/事项编码/事项名称），无法确认办理。'
      return
    }

    materialWorkflowUi.value = { ...materialWorkflowUi.value, confirmedMatterKey: matter.card.id }
    persistWorkflow()
    sendMessage(message)
  }

  /** design.md D2/spec「材料提交与核验是两个独立动作」：群众点击 A/B 材料包按钮。
   * MUST NOT call sendMessage / startAgentChatStream / open any SSE request —
   * this is a pure local UI record, never routed through liveLog/normalizeSseLog
   * the way a real Agent Chat turn is, so it can never be mistaken for one and
   * so it survives independently in sessionStorage across a refresh. */
  function submitMaterialPackage(pkg: MaterialPackage): void {
    if (materialWorkflowUi.value.materialSubmissionRecord) return

    const displayText = pkg === 'complete' ? '已提交 A：完整材料包' : '已提交 B：异常材料包'
    materialWorkflowUi.value = {
      ...materialWorkflowUi.value,
      materialSubmissionRecord: { package: pkg, displayText, submittedAt: Date.now() },
    }
    persistWorkflow()
  }

  /** design.md D9：群众显式核对政策后，才发送事项匹配的唯一触发指令。 */
  function confirmPolicyReview(): void {
    if (isStreaming.value || materialWorkflowUi.value.policyAcknowledged || derived.value.latestMatter) return
    if (regionStore.region !== 'xian' || !hasPolicyResponseEvidence(derived.value.timeline, regionStore.region)) return

    const message = policyAcknowledgementMessage({ region: '西安市', withdrawalReason: '租房提取' })
    if (message == null) return

    materialWorkflowUi.value = { ...materialWorkflowUi.value, policyAcknowledged: true }
    persistWorkflow()
    sendMessage(message)
  }

  /** design.md D2 「核验材料」按钮：审核人员发起核验，材料包取自当前提交记录。 */
  function triggerMaterialCheck(): void {
    if (isStreaming.value || materialWorkflowUi.value.activeOperation !== null) return
    const matter = derived.value.latestMatter
    const pkg = materialWorkflowUi.value.materialSubmissionRecord?.package
    if (!matter || !pkg) return

    const message = materialCheckMessage({
      region: matter.region,
      matterCode: matter.matter_code,
      matterName: matter.matter_name,
      materialPackage: pkg,
    })
    if (message == null) {
      streamError.value = '事项信息不完整（缺少地区/事项编码/事项名称），无法发起材料核验。'
      return
    }

    materialWorkflowUi.value = { ...materialWorkflowUi.value, activeOperation: 'material_check' }
    sendMessage(message)
  }

  /** design.md D4 「提交完整材料包并重新核验」：唯一的异常恢复路径，跳过群众重新
   * 选择材料包的环节，固定以完整材料包重新发起核验。 */
  function resubmitCompleteMaterialCheck(): void {
    if (isStreaming.value || materialWorkflowUi.value.activeOperation !== null) return
    const matter = derived.value.latestMatter
    if (!matter) return

    const message = resubmitCompleteMessage({
      region: matter.region,
      matterCode: matter.matter_code,
      matterName: matter.matter_name,
    })
    if (message == null) {
      streamError.value = '事项信息不完整（缺少地区/事项编码/事项名称），无法发起材料核验（异常重试）。'
      return
    }

    materialWorkflowUi.value = { ...materialWorkflowUi.value, activeOperation: 'material_check' }
    sendMessage(message)
  }

  /** design.md D5 表格第四行：沿用既有 material_check 通过卡片上的 submit_review
   * 动作，只是把发送内容换成自包含模板——不是新增角色拆分，因此不单独导出。 */
  function submitForReview(): void {
    if (isStreaming.value) return
    const matter = derived.value.latestMatter
    if (!matter) return

    const message = submitReviewMessage({
      region: matter.region,
      matterCode: matter.matter_code,
      matterName: matter.matter_name,
    })
    if (message == null) {
      streamError.value = '事项信息不完整（缺少地区/事项编码/事项名称），无法提交人工复核。'
      return
    }

    sendMessage(message)
  }

  /** design.md D5/D6：confirm / submit_review / resubmit_complete 改用自包含模板；
   * 其余（尚未被本 change 收拢的）卡片动作继续走通用的 label 逐字翻译。 */
  function sendCardAction(action: DemoCardAction): void {
    if (action.kind === 'confirm') {
      confirmMatter()
      return
    }
    if (action.kind === 'submit_review') {
      submitForReview()
      return
    }
    if (action.kind === 'resubmit_complete') {
      resubmitCompleteMaterialCheck()
      return
    }
    sendMessage(cardActionToMessage(action))
  }

  function stopGeneration(): void {
    const cfg = sessionStore.config
    if (abortStream) {
      abortStream()
      abortStream = null
    }
    isStreaming.value = false
    clearActiveOperation()
    if (cfg && currentAssistantMessageId.value) {
      void stopEmbedGeneration(
        cfg.apiBaseUrl,
        cfg.embedChannelId,
        sessionStore.sessionToken,
        sessionStore.sessionId,
        sessionStore.sessionSig,
        currentAssistantMessageId.value,
      ).catch(() => {
        // Best-effort — the SSE connection is already aborted client-side.
      })
    }
  }

  /** design.md D6: the ONLY frontend action allowed to call a non-chat Embed API directly. */
  async function resolveApproval(pendingId: string, decision: 'approve' | 'reject'): Promise<void> {
    const cfg = sessionStore.config
    if (!cfg) return
    await resolveEmbedToolApproval(
      cfg.apiBaseUrl,
      cfg.embedChannelId,
      sessionStore.sessionToken,
      sessionStore.sessionId,
      sessionStore.sessionSig,
      pendingId,
      decision,
      decision === 'reject' ? '演示用户点击退回补充' : undefined,
    )
    // The tool_approval_resolved SSE event (already in-flight on the open stream)
    // is what actually updates the derived card — no local optimistic write needed.
  }

  /** design.md D11「重置演示会话」：清空本地状态，新建 Session，不删除旧会话数据。
   * government-service-demo-web-polish 补充：同时清空 materialWorkflowUi 并清除
   * 旧 Session 的 sessionStorage 记录，新会话不继承旧会话的选择。 */
  async function resetConversation(): Promise<void> {
    if (abortStream) {
      abortStream()
      abortStream = null
    }
    isStreaming.value = false
    liveLog.value = []
    historyEvents.value = []
    currentAssistantMessageId.value = null
    regionStore.reset()

    const oldSessionId = sessionStore.sessionId
    if (oldSessionId) clearStoredMaterialWorkflow(oldSessionId)
    materialWorkflowUi.value = emptyMaterialWorkflowUi()

    await sessionStore.resetSession()
  }

  return {
    derived,
    historyLoading,
    historyError,
    isStreaming,
    streamError,
    materialWorkflowUi,
    loadHistory,
    sendMessage,
    sendCardAction,
    confirmPolicyReview,
    submitMaterialPackage,
    triggerMaterialCheck,
    resubmitCompleteMaterialCheck,
    confirmMatter,
    stopGeneration,
    resolveApproval,
    resetConversation,
  }
})
