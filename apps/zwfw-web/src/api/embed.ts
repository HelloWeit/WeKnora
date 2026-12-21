import { fetchEventSource } from '@microsoft/fetch-event-source'
import { object, quickActionLabels, rows, strings, text } from '../guide/shape'
import type { Fields, GuideOptions, HistoryMessage, PromptAnswer, QuickAction, SessionTransport, Wire } from '../guide/shape'

export interface RuntimeConfig extends GuideOptions {
  apiBaseUrl: string
  embedChannelId: string
  embedPublishToken: string
}
interface Handle {
  token: string
  expires: number
  id: string
  sig: string
}
declare global {
  interface Window {
    ZWFW_EMBED?: RuntimeConfig
  }
}
export class ChannelError extends Error {
  constructor(
    readonly status: number,
    action: string,
  ) {
    super(action + (status ? '（HTTP ' + status + '）' : '，请检查通道配置或网络。'))
  }
}
export function readConfig(input: unknown): RuntimeConfig {
  const cfg = object(input),
    channel = text(cfg.embedChannelId),
    token = text(cfg.embedPublishToken)
  if (!channel || !token || typeof cfg.apiBaseUrl !== 'string')
    throw new Error('尚未配置匿名测试通道。')
  const url = new URL(cfg.apiBaseUrl || window.location.origin, window.location.origin)
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error('通道地址无效。')
  return {
    apiBaseUrl: url.href.replace(/\/+$/, ''),
    embedChannelId: channel,
    embedPublishToken: token,
    suggestions: Array.isArray(cfg.suggestions)
      ? rows(cfg.suggestions).map(row => ({ title: text(row.title), ask: text(row.ask) }))
        .filter(suggestion => suggestion.title && suggestion.ask)
      : undefined,
    quickActions: Array.isArray(cfg.quickActions)
      ? [...new Set(strings(cfg.quickActions).filter((value): value is QuickAction =>
        Object.hasOwn(quickActionLabels, value)))]
      : undefined,
  }
}
export async function runtimeConfig(): Promise<RuntimeConfig> {
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = new URL('./config.js', document.baseURI).href
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('尚未配置匿名测试通道。'))
    document.head.appendChild(script)
  })
  return readConfig(window.ZWFW_EMBED)
}
export class EmbedClient implements SessionTransport {
  readonly options: GuideOptions
  private readonly base: string
  private readonly key: string
  private grant: Handle = { token: '', expires: 0, id: '', sig: '' }
  constructor(
    private config: RuntimeConfig,
    private storage: Storage,
  ) {
    this.options = { suggestions: config.suggestions, quickActions: config.quickActions }
    this.base = config.apiBaseUrl + '/api/v1/embed/' + encodeURIComponent(config.embedChannelId)
    this.key = 'zwfw.guide:' + this.base
    try {
      const s = object(JSON.parse(storage.getItem(this.key) || 'null'))
      if (text(s.token).startsWith('ems_') && text(s.id) && text(s.sig))
        this.grant = {
          token: text(s.token),
          expires: Number(s.expires),
          id: text(s.id),
          sig: text(s.sig),
        }
    } catch {
      /* storage can be disabled */
    }
  }
  private save() {
    try {
      this.storage.setItem(this.key, JSON.stringify(this.grant))
    } catch {
      /* tab still works in memory */
    }
  }
  private headers(token: string, signature?: string) {
    const headers: Record<string, string> = {
      Authorization: 'Embed ' + token,
      'Content-Type': 'application/json',
      'Accept-Language': 'zh-CN',
      'X-Request-ID': crypto.randomUUID(),
    }
    if (signature) headers['X-Embed-Session'] = signature
    return headers
  }
  private async json(
    path: string,
    method: string,
    token: string,
    signature: string | undefined,
    action: string,
    body?: unknown,
  ): Promise<Fields> {
    let response: Response
    try {
      response = await fetch(this.base + path, {
        method,
        headers: this.headers(token, signature),
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
      })
    } catch {
      throw new ChannelError(0, action)
    }
    if (!response.ok) throw new ChannelError(response.status, action)
    const result = object(await response.json())
    if (result.success !== true) throw new ChannelError(0, action)
    return result
  }
  private async token(force = false) {
    if (!force && this.grant.token && this.grant.expires > Date.now() + 5000)
      return this.grant.token
    const data = object(
      (
        await this.json(
          '/exchange',
          'POST',
          this.config.embedPublishToken,
          undefined,
          '匿名通道令牌交换失败',
        )
      ).data,
    )
    if (!text(data.session_token).startsWith('ems_') || !(Number(data.expires_in) > 0))
      throw new Error('通道未签发有效短期令牌。')
    this.grant.token = text(data.session_token)
    this.grant.expires = Date.now() + Number(data.expires_in) * 1000
    this.save()
    return this.grant.token
  }
  async open() {
    const configRequest = async (fresh = false) =>
      this.json('/config', 'GET', await this.token(fresh), undefined, '无法核对测试通道')
    let result: Fields
    try {
      result = await configRequest()
    } catch (err) {
      if (!(err instanceof ChannelError) || err.status !== 401) throw err
      result = await configRequest(true)
    }
    const data = object(result.data)
    if (data.allow_file_upload !== false) throw new Error('本导办通道须关闭附件上传。')
    if (!this.grant.id || !this.grant.sig) await this.createSession()
    return this
  }
  private async createSession() {
    const signed = object(
      (await this.json('/sessions', 'POST', await this.token(), undefined, '无法创建匿名签名会话')).data,
    )
    if (!text(signed.id) || !text(signed.sig)) throw new Error('通道未返回签名会话。')
    this.grant.id = text(signed.id)
    this.grant.sig = text(signed.sig)
    this.save()
  }
  async reset() {
    this.grant.id = ''
    this.grant.sig = ''
    this.save()
    await this.createSession()
  }
  async history(): Promise<HistoryMessage[]> {
    const { id, sig } = this.grant
    const pages: HistoryMessage[][] = []
    const seen = new Set<string>()
    let cursor = ''
    for (;;) {
      const path =
        '/messages/' +
        encodeURIComponent(id) +
        '/load?limit=50' +
        (cursor ? '&before_time=' + encodeURIComponent(cursor) : '')
      const load = async (force = false) =>
        this.json(path, 'GET', await this.token(force), sig, '会话历史读取失败')
      let result: Fields
      try {
        result = await load()
      } catch (err) {
        if (err instanceof ChannelError && err.status === 404) {
          if (this.grant.id === id && this.grant.sig === sig) {
            this.grant.id = ''
            this.grant.sig = ''
            this.save()
          }
          throw new Error('此前的匿名会话已不可用，重试可开始新的导办会话。')
        }
        if (!(err instanceof ChannelError) || err.status !== 401) throw err
        result = await load(true)
      }
      if (!Array.isArray(result.data)) throw new Error('会话历史格式无效。')
      const page = result.data as HistoryMessage[]
      pages.unshift(
        page.filter((m) => m && typeof m.id === 'string' && !seen.has(m.id) && seen.add(m.id)),
      )
      const next = page[0]?.created_at
      if (page.length < 50 || !next || next === cursor) break
      cursor = next
    }
    return pages.flat()
  }
  async stream(query: string, onEvent: (e: Wire) => void, signal: AbortSignal) {
    const { id, sig } = this.grant
    const token = await this.token()
    if (signal.aborted) return
    let ended = false
    await fetchEventSource(this.base + '/agent-chat/' + encodeURIComponent(id), {
      signal,
      openWhenHidden: true,
      method: 'POST',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers: { ...this.headers(token, sig), Accept: 'text/event-stream' },
      body: JSON.stringify({ query, agent_enabled: true }),
      async onopen(r) {
        if (!r.ok || !r.headers.get('Content-Type')?.includes('text/event-stream'))
          throw new ChannelError(r.status, '导办对话连接失败')
      },
      onmessage(frame) {
        if (!frame.data) return
        const data = object(JSON.parse(frame.data))
        if (typeof data.response_type !== 'string') return
        if (['complete', 'stop', 'run_suspended', 'error'].includes(data.response_type)) ended = true
        onEvent(data as unknown as Wire)
      },
      onclose() {
        if (!ended && !signal.aborted) throw new Error('对话连接已中断，请重新提问。')
      },
      onerror(err) {
        throw err instanceof ChannelError ? err : new Error('对话连接已中断，请重新提问。')
      },
    })
  }
  async resolve(id: string, answer: PromptAnswer) {
    const { id: sessionId, sig } = this.grant
    const path =
      '/sessions/' + encodeURIComponent(sessionId) + '/prompts/' + encodeURIComponent(id)
    const res = await this.json(path, 'POST', await this.token(), sig, '澄清回答未送达', {
      kind: 'ask_user',
      response: answer,
    })
    return res.resumed === true
  }
  async stop(id: string) {
    const { id: sessionId, sig } = this.grant
    await this.json(
      '/sessions/' + encodeURIComponent(sessionId) + '/stop',
      'POST',
      await this.token(),
      sig,
      '停止生成失败',
      { message_id: id },
    )
  }
}
