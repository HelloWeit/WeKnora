import { afterEach, describe, expect, it } from 'vitest'
import { loadRuntimeConfig, RuntimeConfigError } from '../runtimeConfig'

function setWindowConfig(value: unknown): void {
  ;(globalThis as unknown as { window: unknown }).window = value
}

afterEach(() => {
  setWindowConfig(undefined)
})

describe('loadRuntimeConfig — 配置缺失时安全失败', () => {
  it('window.__WEKNORA_DEMO_CONFIG__ 缺失时抛出 RuntimeConfigError，不返回部分配置', () => {
    setWindowConfig({})
    expect(() => loadRuntimeConfig()).toThrow(RuntimeConfigError)
  })

  it('缺少地区标签映射时也安全失败', () => {
    setWindowConfig({
      __WEKNORA_DEMO_CONFIG__: {
        apiBaseUrl: 'https://example.com',
        embedChannelId: 'chan-1',
        embedPublishToken: 'token-1',
        knowledgeBaseId: 'kb-1',
        regionTagIds: { xian: 'tag-1' },
      },
    })
    expect(() => loadRuntimeConfig()).toThrow(RuntimeConfigError)
  })

  it('完整配置时返回并去除 apiBaseUrl 尾部斜杠', () => {
    setWindowConfig({
      __WEKNORA_DEMO_CONFIG__: {
        apiBaseUrl: 'https://example.com/',
        embedChannelId: 'chan-1',
        embedPublishToken: 'token-1',
        knowledgeBaseId: 'kb-1',
        regionTagIds: { xian: 'tag-1', xianyang: 'tag-2', yulin: 'tag-3' },
      },
    })
    const cfg = loadRuntimeConfig()
    expect(cfg.apiBaseUrl).toBe('https://example.com')
    expect(cfg.regionTagIds.yulin).toBe('tag-3')
  })
})
