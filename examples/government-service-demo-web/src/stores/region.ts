// fund_region_status / fund_region（design.md D7，tasks.md 5.4）。
// 只有显式按钮点击或确定性关键词匹配（regionMatcher.ts）能确认地区；
// 纯居住地表达、歧义、多地区一律保持 unconfirmed，不发送地区标签过滤条件。

import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { MentionedItem } from '../api/agentChatStream'
import type { RegionKey, RegionTagIds } from '../config/runtimeConfig'
import { matchConfirmedRegion } from '../utils/regionMatcher'

export type FundRegionStatus = 'unconfirmed' | 'confirmed'

export const useRegionStore = defineStore('region', () => {
  const status = ref<FundRegionStatus>('unconfirmed')
  const region = ref<RegionKey | null>(null)

  const isConfirmed = computed(() => status.value === 'confirmed' && region.value !== null)

  function confirmRegion(next: RegionKey): void {
    region.value = next
    status.value = 'confirmed'
  }

  /** design.md D7 point 4 second bullet: deterministic fallback over the user's own raw message. */
  function tryConfirmFromUserText(rawText: string): RegionKey | null {
    const matched = matchConfirmedRegion(rawText)
    if (matched) confirmRegion(matched)
    return matched
  }

  function reset(): void {
    status.value = 'unconfirmed'
    region.value = null
  }

  function buildMentionedItems(cfg: { knowledgeBaseId: string; regionTagIds: RegionTagIds }): MentionedItem[] {
    if (!isConfirmed.value || !region.value) return []
    return [{ type: 'tag', id: cfg.regionTagIds[region.value], kb_id: cfg.knowledgeBaseId }]
  }

  return { status, region, isConfirmed, confirmRegion, tryConfirmFromUserText, reset, buildMentionedItems }
})
