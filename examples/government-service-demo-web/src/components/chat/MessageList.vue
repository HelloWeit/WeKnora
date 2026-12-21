<template>
  <div ref="listEl" class="message-list">
    <div v-if="entries.length === 0" class="empty-hint">
      在下方输入一句话开始，例如“我在西安缴存公积金，现在租房，想申请提取”。
    </div>
    <TimelineEntryRenderer
      v-for="entry in displayedEntries"
      :key="entry.entryId"
      :entry="entry"
      @card-action="(a) => emit('card-action', a)"
    />
    <PolicyReviewPrompt />
    <MaterialPackageChoice />
    <div v-if="isStreaming" class="streaming-hint">
      <t-loading size="small" />
      <span>正在处理…</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { TimelineEntry } from '../../derivation/types'
import type { DemoCardAction } from '../../types/protocol'
import type { MaterialSubmissionRecord } from '../../types/materialWorkflow'
import { mergeMaterialSubmissionRecord } from '../../utils/materialSubmissionTimeline'
import TimelineEntryRenderer from './TimelineEntryRenderer.vue'
import PolicyReviewPrompt from './PolicyReviewPrompt.vue'
import MaterialPackageChoice from './MaterialPackageChoice.vue'

const props = defineProps<{
  entries: TimelineEntry[]
  isStreaming: boolean
  materialSubmissionRecord: MaterialSubmissionRecord | null
}>()
const emit = defineEmits<{ 'card-action': [DemoCardAction] }>()

const listEl = ref<HTMLDivElement | null>(null)
const displayedEntries = computed(() => mergeMaterialSubmissionRecord(props.entries, props.materialSubmissionRecord))

watch(
  () => [displayedEntries.value.length, props.isStreaming],
  async () => {
    await nextTick()
    if (listEl.value) listEl.value.scrollTop = listEl.value.scrollHeight
  },
)
</script>

<style scoped>
.message-list {
  flex: 1;
  overflow-y: auto;
  padding: 16px 20px;
}

.empty-hint {
  color: #999;
  font-size: 13px;
  text-align: center;
  margin-top: 40px;
}

.streaming-hint {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #888;
  font-size: 13px;
  margin-top: 8px;
}
</style>
