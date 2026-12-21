import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EmbedClient, type RuntimeConfig } from '../src/api/embed'
class MemoryStorage implements Storage {
  map = new Map<string, string>()
  get length() {
    return this.map.size
  }
  clear() {
    this.map.clear()
  }
  getItem(k: string) {
    return this.map.get(k) ?? null
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null
  }
  removeItem(k: string) {
    this.map.delete(k)
  }
  setItem(k: string, v: string) {
    this.map.set(k, v)
  }
}
const config: RuntimeConfig = {
  apiBaseUrl: 'http://localhost',
  embedChannelId: 'test',
  embedPublishToken: 'fixture-publish',
}
const result = (data: unknown, status = 200) =>
  new Response(JSON.stringify({ success: true, data }), { status })
const grant = { session_token: 'ems_fixture', expires_in: 1800 },
  signed = { id: 's1', sig: 'fixture-handle' }
let storage: MemoryStorage
beforeEach(() => {
  storage = new MemoryStorage()
})
afterEach(() => vi.unstubAllGlobals())
function jsonMock(data: Response[]) {
  const mock = vi.fn(async () => data.shift()!)
  vi.stubGlobal('fetch', mock)
  return mock
}
describe('匿名 Embed 请求契约（固定响应）', () => {
  it('交换、签名会话、读取、澄清与停止都使用对应凭据', async () => {
    const mock = jsonMock([
      result(grant),
      result({ allow_file_upload: false }),
      result(signed, 201),
      result([]),
      new Response(JSON.stringify({ success: true, resumed: true })),
      result({}),
    ])
    const client = await new EmbedClient(config, storage).open()
    await client.history()
    expect(await client.resolve('p1', { selected: ['合成区'] })).toBe(true)
    await client.stop('m1')
    const requests = mock.mock.calls as unknown as [string, RequestInit][]
    expect(requests.map(([u]) => u.split('/embed/test')[1])).toEqual([
      '/exchange',
      '/config',
      '/sessions',
      '/messages/s1/load?limit=50',
      '/sessions/s1/prompts/p1',
      '/sessions/s1/stop',
    ])
    requests.forEach(([, init], i) => {
      const h = new Headers(init.headers)
      expect(h.get('Authorization')).toBe('Embed ' + (i === 0 ? 'fixture-publish' : 'ems_fixture'))
      expect(h.get('X-Embed-Session')).toBe(i >= 3 ? 'fixture-handle' : null)
      expect(init.credentials).toBe('omit')
    })
    expect(JSON.parse(String(requests[4][1].body))).toEqual({
      kind: 'ask_user',
      response: { selected: ['合成区'] },
    })
    expect(JSON.parse(String(requests[5][1].body))).toEqual({ message_id: 'm1' })
    expect([...storage.map.values()].join('')).not.toContain('fixture-publish')
  })
  it.each([403, 503])('令牌交换 HTTP %s 时停止，无降级请求', async (status) => {
    const mock = jsonMock([result({}, status)])
    await expect(new EmbedClient(config, storage).open()).rejects.toThrow('HTTP ' + status)
    expect(mock).toHaveBeenCalledTimes(1)
    expect(storage.length).toBe(0)
  })
  it('附件开关未关闭，不能启动 F1 会话', async () => {
    const mock = jsonMock([result(grant), result({ allow_file_upload: true })])
    await expect(new EmbedClient(config, storage).open()).rejects.toThrow('关闭附件上传')
    expect(mock).toHaveBeenCalledTimes(2)
  })
  it('刷新复用签名句柄和短期令牌，不创建重复会话', async () => {
    const mock = jsonMock([
      result(grant),
      result({ allow_file_upload: false }),
      result(signed, 201),
      result({ allow_file_upload: false }),
      result([]),
    ])
    await new EmbedClient(config, storage).open()
    const refreshed = await new EmbedClient(config, storage).open()
    await refreshed.history()
    expect(mock).toHaveBeenCalledTimes(5)
  })
  it('新对话创建新签名，晚到的旧历史 404 不删除它', async () => {
    const mock = jsonMock([
      result(grant),
      result({ allow_file_upload: false }),
      result(signed, 201),
    ])
    const client = await new EmbedClient(config, storage).open()
    let respond!: (response: Response) => void
    const old = new Promise<Response>(resolve => { respond = resolve })
    mock.mockImplementationOnce(async () => old)
      .mockResolvedValueOnce(result({ id: 's2', sig: 'new-signature' }, 201))
      .mockResolvedValueOnce(result({ allow_file_upload: false }))
      .mockResolvedValueOnce(result([]))
    const oldHistory = client.history()
    await client.reset()
    respond(result({}, 404))
    await expect(oldHistory).rejects.toThrow('此前的匿名会话已不可用')
    const refreshed = await new EmbedClient(config, storage).open()
    await refreshed.history()
    const requests = mock.mock.calls as unknown as [string, RequestInit][]
    expect(requests[3][0]).toContain('/messages/s1/')
    expect(new Headers(requests[3][1].headers).get('X-Embed-Session')).toBe('fixture-handle')
    expect(requests[4][0]).toMatch(/\/sessions$/)
    expect(requests.at(-1)?.[0]).toContain('/messages/s2/')
    expect(new Headers(requests.at(-1)?.[1].headers).get('X-Embed-Session')).toBe('new-signature')
  })
  it('过期缓存短令牌可重新交换，已丢失的会话只有重试后才新建', async () => {
    const mock = jsonMock([
      result(grant),
      result({ allow_file_upload: false }),
      result(signed, 201),
      result({}, 401),
      result({ ...grant, session_token: 'ems_refreshed' }),
      result({ allow_file_upload: false }),
      result({}, 404),
      result(grant),
      result({ allow_file_upload: false }),
      result({ id: 's2', sig: 'second' }, 201),
      result([]),
    ])
    await new EmbedClient(config, storage).open()
    const restored = await new EmbedClient(config, storage).open()
    await expect(restored.history()).rejects.toThrow('此前的匿名会话已不可用')
    expect(mock).toHaveBeenCalledTimes(7)
    const next = await new EmbedClient(config, storage).open()
    expect(await next.history()).toEqual([])
    expect(mock).toHaveBeenCalledTimes(11)
  })
})
