// 地区确认的确定性关键词匹配器（design.md D7 第 4/5 点，Risk 第 2 条）。
//
// ⚠️ 判断调用：design.md 只给出了正/反面例句，没有给出精确算法。本实现的规则：
// 1. 消息中必须“恰好命中一个”地区城市名，出现 0 个或 ≥2 个地区一律 unconfirmed
//    （D7 第 5 点“任意消息同时出现多个地区或语义不明确时也保持 unconfirmed”）。
// 2. 命中的城市若只出现在“居住地/租房地”句式里（如“我在西安租房”“住在咸阳”
//    “房子在榆林”），且句中没有另外出现“<城市>公积金”紧邻表达或
//    “缴存/办理”与该城市的关联表达，则视为纯居住地表达，不确认。
// 3. 除此之外，只要出现“<城市>公积金”紧邻表达，或“缴存/办理”与该城市关联出现
//    （不要求相邻顺序），即视为明确的缴存/办理地表达，确认该地区。
//
// 这套规则经过 spec.md 全部相关 Scenario 与 prompts.md「配置验收」例句校验
// （见 __tests__/regionMatcher.spec.ts），但没有穷尽所有口语表达——
// 遗漏被 design.md 列为已知风险（Risks 第 2 条），不是本实现的缺陷。

import type { RegionKey } from '../config/runtimeConfig'

const CITY_NAMES: Record<RegionKey, string> = {
  xian: '西安',
  xianyang: '咸阳',
  yulin: '榆林',
}

function countOccurrences(text: string, needle: string): number {
  if (!needle) return 0
  return text.split(needle).length - 1
}

function detectSingleCity(text: string): RegionKey | null {
  const hits = (Object.entries(CITY_NAMES) as [RegionKey, string][]).filter(
    ([, name]) => countOccurrences(text, name) > 0,
  )
  if (hits.length !== 1) return null
  return hits[0][0]
}

function isResidenceOnlyExpression(text: string, city: string): boolean {
  const patterns = [
    new RegExp(`(住在|家在|人在)${city}`),
    new RegExp(`${city}(市)?(租房|租住|居住)`),
    new RegExp(`房子在${city}`),
  ]
  return patterns.some((p) => p.test(text))
}

function hasExplicitFundRegionExpression(text: string, city: string): boolean {
  const adjacentFund = new RegExp(`${city}(市)?公积金|公积金(.{0,6})${city}`)
  const explicitAction = new RegExp(`${city}(.{0,6})?(缴存|办理)|(缴存|办理)(地)?(是|为)?(.{0,6})?${city}`)
  return adjacentFund.test(text) || explicitAction.test(text)
}

/** Deterministic fallback: does this raw user message, on its own, confirm a fund region? Returns null when not confirmed. */
export function matchConfirmedRegion(rawUserText: string): RegionKey | null {
  const text = (rawUserText || '').trim()
  if (!text) return null

  const city = detectSingleCity(text)
  if (!city) return null

  const cityName = CITY_NAMES[city]
  if (hasExplicitFundRegionExpression(text, cityName)) return city
  if (isResidenceOnlyExpression(text, cityName)) return null
  return null
}

export function regionQuickReplyMessage(region: RegionKey): string {
  return `我的公积金缴存/办理地是${CITY_NAMES[region]}`
}

export function regionDisplayName(region: RegionKey | null): string {
  if (!region) return '待确认'
  return CITY_NAMES[region]
}

export const REGION_CITY_NAMES = CITY_NAMES
