import { describe, expect, it, vi } from 'vitest'
import { EmbedClient } from '../src/api/embed'

const { send } = vi.hoisted(() => ({ send: vi.fn() }))
vi.mock('@microsoft/fetch-event-source', () => ({ fetchEventSource: send }))

describe('Embed 自由输入的请求内容', () => {
  it('逐字传递复杂口语与换行，并仅发送既有 Embed API 字段', async () => {
    const input = '  我在西安看的病。\n回到黄陵老家想问问能不能办，要带啥？  '
    const storage: Pick<Storage, 'getItem' | 'setItem'> = {
      getItem: () => JSON.stringify({ token: 'ems_fixture', id: 'session', sig: 'signature', expires: Date.now() + 60000 }),
      setItem: () => {},
    }
    const client = new EmbedClient({
      apiBaseUrl: 'https://example.invalid', embedChannelId: 'fixture',
      embedPublishToken: 'test-fixture-publish',
    }, storage as Storage)
    await client.stream(input, () => {}, new AbortController().signal)
    const [url, params] = send.mock.calls[0]
    expect(url).toBe('https://example.invalid/api/v1/embed/fixture/agent-chat/session')
    expect(JSON.parse(params.body)).toEqual({ query: input, agent_enabled: true })
    expect(params.headers['X-Embed-Session']).toBe('signature')
  })
})
