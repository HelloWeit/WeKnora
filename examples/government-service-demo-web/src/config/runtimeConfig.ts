// 运行时配置加载（design.md D2/D12）。
//
// 唯一来源是 index.html 提前加载的 public/config.js 写入的
// window.__WEKNORA_DEMO_CONFIG__；页面本身不提供登录、API Key 或 JWT 输入框，
// 缺失任何必填字段时安全失败（RuntimeConfigError），不静默回退到浏览器录入凭据。

export interface RegionTagIds {
  xian: string
  xianyang: string
  yulin: string
}

export type RegionKey = keyof RegionTagIds

export interface RuntimeConfig {
  apiBaseUrl: string
  embedChannelId: string
  embedPublishToken: string
  knowledgeBaseId: string
  regionTagIds: RegionTagIds
}

interface RawRuntimeConfig {
  apiBaseUrl?: unknown
  embedChannelId?: unknown
  embedPublishToken?: unknown
  knowledgeBaseId?: unknown
  regionTagIds?: {
    xian?: unknown
    xianyang?: unknown
    yulin?: unknown
  }
}

declare global {
  interface Window {
    __WEKNORA_DEMO_CONFIG__?: RawRuntimeConfig
  }
}

export class RuntimeConfigError extends Error {
  readonly missingFields: string[]

  constructor(missingFields: string[]) {
    super(`演示前端运行配置缺失：${missingFields.join('、')}`)
    this.name = 'RuntimeConfigError'
    this.missingFields = missingFields
  }
}

function nonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0
}

/** Reads and validates window.__WEKNORA_DEMO_CONFIG__. Throws RuntimeConfigError (never returns partial/undefined config) when required fields are missing. */
export function loadRuntimeConfig(): RuntimeConfig {
  const raw = window.__WEKNORA_DEMO_CONFIG__ || {}
  const missing: string[] = []

  if (!nonEmptyString(raw.apiBaseUrl)) missing.push('apiBaseUrl')
  if (!nonEmptyString(raw.embedChannelId)) missing.push('embedChannelId')
  if (!nonEmptyString(raw.embedPublishToken)) missing.push('embedPublishToken')
  if (!nonEmptyString(raw.knowledgeBaseId)) missing.push('knowledgeBaseId')

  const tags = raw.regionTagIds || {}
  if (!nonEmptyString(tags.xian)) missing.push('regionTagIds.xian')
  if (!nonEmptyString(tags.xianyang)) missing.push('regionTagIds.xianyang')
  if (!nonEmptyString(tags.yulin)) missing.push('regionTagIds.yulin')

  if (missing.length > 0) {
    throw new RuntimeConfigError(missing)
  }

  return {
    apiBaseUrl: (raw.apiBaseUrl as string).replace(/\/+$/, ''),
    embedChannelId: raw.embedChannelId as string,
    embedPublishToken: raw.embedPublishToken as string,
    knowledgeBaseId: raw.knowledgeBaseId as string,
    regionTagIds: {
      xian: tags.xian as string,
      xianyang: tags.xianyang as string,
      yulin: tags.yulin as string,
    },
  }
}
