// Embed 会话建立（design.md D2，tasks.md 4.2/4.3）：exchange publish token →
// 建签名 Session；无登录页，配置缺失时安全失败，不回退到浏览器录入凭据。

import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { createEmbedSession, exchangeEmbedToken } from '../api/embedClient'
import { clearStoredSession, persistSession, readStoredSession } from '../api/sessionPersistence'
import { loadRuntimeConfig, RuntimeConfigError, type RuntimeConfig } from '../config/runtimeConfig'

export const useSessionStore = defineStore('session', () => {
  const config = ref<RuntimeConfig | null>(null)
  const configError = ref<string | null>(null)
  const sessionToken = ref('')
  const sessionId = ref('')
  const sessionSig = ref('')
  const bootstrapping = ref(false)
  const bootstrapError = ref<string | null>(null)

  const bootstrapped = computed(() => Boolean(sessionToken.value && sessionId.value && sessionSig.value))

  async function establishNewSession(cfg: RuntimeConfig): Promise<void> {
    const { sessionToken: token } = await exchangeEmbedToken(cfg)
    const { sessionId: sid, sig } = await createEmbedSession(cfg.apiBaseUrl, cfg.embedChannelId, token)
    sessionToken.value = token
    sessionId.value = sid
    sessionSig.value = sig
    persistSession(cfg.embedChannelId, { sessionToken: token, sessionId: sid, sessionSig: sig })
  }

  /** First-open bootstrap (design.md D2 Scenario「首次打开自动建立演示会话」): reuse a
   * sessionStorage-persisted session so a page refresh keeps the same conversation for
   * history replay (D10), instead of always minting a brand new one. */
  async function bootstrap(): Promise<void> {
    if (bootstrapping.value || bootstrapped.value) return
    bootstrapping.value = true
    bootstrapError.value = null
    try {
      const cfg = loadRuntimeConfig()
      config.value = cfg

      const stored = readStoredSession(cfg.embedChannelId)
      if (stored) {
        sessionToken.value = stored.sessionToken
        sessionId.value = stored.sessionId
        sessionSig.value = stored.sessionSig
        return
      }

      await establishNewSession(cfg)
    } catch (err) {
      if (err instanceof RuntimeConfigError) {
        configError.value = err.message
      } else {
        bootstrapError.value = err instanceof Error ? err.message : String(err)
      }
    } finally {
      bootstrapping.value = false
    }
  }

  /** 演示控制面板「重置演示会话」（design.md D11）：不删除旧 Session，只是新建一个。 */
  async function resetSession(): Promise<void> {
    if (!config.value) return
    clearStoredSession(config.value.embedChannelId)
    sessionToken.value = ''
    sessionId.value = ''
    sessionSig.value = ''
    await establishNewSession(config.value)
  }

  return {
    config,
    configError,
    bootstrapError,
    bootstrapping,
    bootstrapped,
    sessionToken,
    sessionId,
    sessionSig,
    bootstrap,
    resetSession,
  }
})
