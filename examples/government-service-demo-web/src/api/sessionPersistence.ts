// Embed session_token/session_id/sig 只存 sessionStorage（design.md D2 第 4 点），
// 不落 localStorage、不落 Cookie，标签页关闭即失效。

export interface StoredEmbedSession {
  sessionToken: string
  sessionId: string
  sessionSig: string
}

function storageKey(channelId: string): string {
  return `gov-demo-web:embed-session:${channelId}`
}

export function readStoredSession(channelId: string): StoredEmbedSession | null {
  try {
    const raw = sessionStorage.getItem(storageKey(channelId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredEmbedSession>
    if (!parsed.sessionToken || !parsed.sessionId || !parsed.sessionSig) return null
    return parsed as StoredEmbedSession
  } catch {
    return null
  }
}

export function persistSession(channelId: string, session: StoredEmbedSession): void {
  try {
    sessionStorage.setItem(storageKey(channelId), JSON.stringify(session))
  } catch {
    // sessionStorage unavailable (e.g. private mode) — session just won't survive a refresh.
  }
}

export function clearStoredSession(channelId: string): void {
  try {
    sessionStorage.removeItem(storageKey(channelId))
  } catch {
    // ignore
  }
}
