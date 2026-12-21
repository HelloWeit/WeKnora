// Embed Channel 薄请求封装（design.md D2/D12，字段形状事实来源
// test-report.md §1.1-§1.4、frontend/src/api/embed/index.ts 只读参考，未 import 其源码）。
//
// 统一携带 Authorization: Embed <token>；会话级请求另加 X-Embed-Session。
// 错误信息不回显 token 内容（安全失败，design.md「配置缺失时安全失败」场景）。

import type { RuntimeConfig } from '../config/runtimeConfig'
import type { HistoryMessage } from '../types/history'

export class EmbedApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'EmbedApiError'
    this.status = status
  }
}

async function embedFetch<T>(url: string, init: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch {
    // Never leak the request init (may carry the Authorization header) into the error message.
    throw new EmbedApiError(0, '无法连接到 WeKnora 服务，请检查网络或部署配置')
  }
  if (!res.ok) {
    throw new EmbedApiError(res.status, `请求失败（HTTP ${res.status}）`)
  }
  return (await res.json()) as T
}

export async function exchangeEmbedToken(
  config: Pick<RuntimeConfig, 'apiBaseUrl' | 'embedChannelId' | 'embedPublishToken'>,
): Promise<{ sessionToken: string; expiresIn: number }> {
  const body = await embedFetch<{ success: boolean; data: { session_token: string; expires_in: number } }>(
    `${config.apiBaseUrl}/api/v1/embed/${config.embedChannelId}/exchange`,
    { method: 'POST', headers: { Authorization: `Embed ${config.embedPublishToken}` } },
  )
  return { sessionToken: body.data.session_token, expiresIn: body.data.expires_in }
}

export async function createEmbedSession(
  apiBaseUrl: string,
  channelId: string,
  sessionToken: string,
): Promise<{ sessionId: string; sig: string }> {
  const body = await embedFetch<{ success: boolean; data: { id: string; sig: string } }>(
    `${apiBaseUrl}/api/v1/embed/${channelId}/sessions`,
    { method: 'POST', headers: { Authorization: `Embed ${sessionToken}` } },
  )
  return { sessionId: body.data.id, sig: body.data.sig }
}

export async function loadEmbedHistory(
  apiBaseUrl: string,
  channelId: string,
  sessionToken: string,
  sessionId: string,
  sessionSig: string,
  limit = 100,
): Promise<HistoryMessage[]> {
  const body = await embedFetch<{ success: boolean; data: HistoryMessage[] }>(
    `${apiBaseUrl}/api/v1/embed/${channelId}/messages/${sessionId}/load?limit=${limit}`,
    {
      method: 'GET',
      headers: { Authorization: `Embed ${sessionToken}`, 'X-Embed-Session': sessionSig },
    },
  )
  return body.data
}

export async function resolveEmbedToolApproval(
  apiBaseUrl: string,
  channelId: string,
  sessionToken: string,
  sessionId: string,
  sessionSig: string,
  pendingId: string,
  decision: 'approve' | 'reject',
  reason?: string,
): Promise<void> {
  await embedFetch(
    `${apiBaseUrl}/api/v1/embed/${channelId}/sessions/${encodeURIComponent(sessionId)}/tool-approvals/${encodeURIComponent(pendingId)}`,
    {
      method: 'POST',
      headers: {
        Authorization: `Embed ${sessionToken}`,
        'X-Embed-Session': sessionSig,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ decision, reason }),
    },
  )
}

export async function stopEmbedGeneration(
  apiBaseUrl: string,
  channelId: string,
  sessionToken: string,
  sessionId: string,
  sessionSig: string,
  messageId: string,
): Promise<void> {
  await embedFetch(`${apiBaseUrl}/api/v1/embed/${channelId}/sessions/${sessionId}/stop`, {
    method: 'POST',
    headers: {
      Authorization: `Embed ${sessionToken}`,
      'X-Embed-Session': sessionSig,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ message_id: messageId }),
  })
}
