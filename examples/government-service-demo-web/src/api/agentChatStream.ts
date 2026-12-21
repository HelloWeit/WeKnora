// Embed Agent Chat SSE 接入（design.md D1：复用 @microsoft/fetch-event-source，
// tasks.md 5.1）。线格式与字段形状事实来源 test-report.md、internal/types/chat.go。

import { fetchEventSource } from '@microsoft/fetch-event-source'
import type { StreamResponse } from '../types/sse'

export interface MentionedItem {
  type: 'tag'
  id: string
  kb_id: string
}

export interface AgentChatStreamParams {
  apiBaseUrl: string
  channelId: string
  sessionToken: string
  sessionId: string
  sessionSig: string
  query: string
  mentionedItems?: MentionedItem[]
  onEvent: (res: StreamResponse) => void
  onError: (err: unknown) => void
  onDone: () => void
}

function generateRequestId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** Starts the SSE stream; returns an abort function. */
export function startAgentChatStream(params: AgentChatStreamParams): () => void {
  const controller = new AbortController()
  const url = `${params.apiBaseUrl}/api/v1/embed/${params.channelId}/agent-chat/${params.sessionId}`

  const body: Record<string, unknown> = {
    query: params.query,
    agent_enabled: true,
  }
  if (params.mentionedItems && params.mentionedItems.length > 0) {
    body.mentioned_items = params.mentionedItems
  }

  void fetchEventSource(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Embed ${params.sessionToken}`,
      'X-Embed-Session': params.sessionSig,
      'Accept-Language': 'zh-CN',
      'X-Request-ID': generateRequestId(),
    },
    body: JSON.stringify(body),
    signal: controller.signal,
    openWhenHidden: true,

    async onopen(res) {
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`)
      }
    },

    onmessage(ev) {
      if (!ev.data) return
      try {
        const parsed = JSON.parse(ev.data) as StreamResponse
        params.onEvent(parsed)
      } catch {
        // Malformed frame — ignore rather than crash the stream.
      }
    },

    onerror(err) {
      params.onError(err)
      // Re-throw so fetch-event-source stops its built-in retry loop —
      // a demo session should surface the error, not silently reconnect forever.
      throw err
    },

    onclose() {
      params.onDone()
    },
  }).catch((err) => {
    params.onError(err)
  })

  return () => controller.abort()
}
