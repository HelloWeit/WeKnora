<template>
  <div class="quick-reply-chips">
    <div class="chip-group">
      <span class="chip-group-label">缴存/办理地：</span>
      <t-tag v-for="r in regions" :key="r.key" theme="default" variant="outline" class="chip" @click="onRegionClick(r.key)">
        {{ r.label }}
      </t-tag>
    </div>
    <div class="chip-group">
      <span class="chip-group-label">提取情形：</span>
      <t-tag v-for="w in withdrawalReasons" :key="w" theme="default" variant="outline" class="chip" @click="onWithdrawalClick(w)">
        {{ w }}
      </t-tag>
    </div>
  </div>
</template>

<script setup lang="ts">
// design.md D8：静态预置、始终可见，不依据模型输出动态生成或隐藏。
import type { RegionKey } from '../../config/runtimeConfig'
import { regionQuickReplyMessage } from '../../utils/regionMatcher'
import { withdrawalReasonMessage } from '../../utils/cardMessageTranslation'
import { useRegionStore } from '../../stores/region'

const emit = defineEmits<{ send: [string] }>()
const regionStore = useRegionStore()

const regions: Array<{ key: RegionKey; label: string }> = [
  { key: 'xian', label: '西安' },
  { key: 'xianyang', label: '咸阳' },
  { key: 'yulin', label: '榆林' },
]

const withdrawalReasons: Array<'租房' | '购房' | '偿还住房贷款' | '离退休' | '其他'> = [
  '租房',
  '购房',
  '偿还住房贷款',
  '离退休',
  '其他',
]

function onRegionClick(key: RegionKey) {
  // design.md D7 point 4 first bullet: an explicit chip click is itself a confirming source.
  regionStore.confirmRegion(key)
  emit('send', regionQuickReplyMessage(key))
}

function onWithdrawalClick(reason: (typeof withdrawalReasons)[number]) {
  emit('send', withdrawalReasonMessage(reason))
}
</script>

<style scoped>
.quick-reply-chips {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 8px 20px;
  border-top: 1px solid #f0f1f3;
}

.chip-group {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.chip-group-label {
  font-size: 12px;
  color: #888;
  margin-right: 2px;
}

.chip {
  cursor: pointer;
}
</style>
