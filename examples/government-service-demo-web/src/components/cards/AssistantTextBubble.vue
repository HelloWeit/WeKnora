<template>
  <div class="assistant-message-row">
    <div class="assistant-bubble">
      <div
        ref="contentEl"
        class="assistant-content"
        :style="isCollapsed ? { maxHeight: `${collapseMaxHeightPx}px`, overflow: 'hidden' } : {}"
      >{{ cleanedContent }}</div>
      <button v-if="overflowing" type="button" class="fold-toggle" @click="expanded = !expanded">
        {{ expanded ? '收起' : '展开' }}
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
// design.md D3/D6.6：Agent 自然语言只做简短引导语展示，结构化状态由卡片承载，
// 这里不对 content 做任何业务解析。
//
// government-service-demo-web-polish design.md D7：
// 1. 渲染前先清理已知的 <kb .../> 内联引用标记（纯文本清洗，见 sanitizeAssistantText.ts）。
// 2. 超过约 12 个视觉行高的正文默认折叠，折叠判定基于挂载/更新后测得的真实
//    scrollHeight（见 overflowFold.ts），不统计文本换行符数量。
import { computed, nextTick, onMounted, onUpdated, ref } from 'vue'
import { stripKbReferenceMarkers } from '../../utils/sanitizeAssistantText'
import { foldMaxHeightPx, isContentOverflowing } from '../../utils/overflowFold'

const props = defineProps<{ content: string }>()

const contentEl = ref<HTMLDivElement | null>(null)
const expanded = ref(false)
const overflowing = ref(false)

const cleanedContent = computed(() => stripKbReferenceMarkers(props.content))
const collapseMaxHeightPx = foldMaxHeightPx()
const isCollapsed = computed(() => overflowing.value && !expanded.value)

async function measureOverflow(): Promise<void> {
  await nextTick()
  const el = contentEl.value
  if (!el) return
  // scrollHeight reflects the full natural content height even while the
  // element is currently clipped by max-height/overflow:hidden, so comparing
  // it against the fixed collapse threshold works regardless of the current
  // expanded/collapsed CSS state.
  overflowing.value = isContentOverflowing(el.scrollHeight, collapseMaxHeightPx)
}

onMounted(measureOverflow)
onUpdated(measureOverflow)
</script>

<style scoped>
.assistant-message-row {
  display: flex;
  justify-content: flex-start;
  margin: 6px 0;
}

.assistant-bubble {
  background: #fff;
  border: 1px solid #e7e9ee;
  color: #1a1f2e;
  padding: 8px 14px;
  border-radius: 12px 12px 12px 2px;
  max-width: 70%;
  font-size: 14px;
}

.assistant-content {
  line-height: 1.57;
  white-space: pre-wrap;
}

.fold-toggle {
  margin-top: 6px;
  border: none;
  background: none;
  color: #2563eb;
  font-size: 12px;
  cursor: pointer;
  padding: 0;
}
</style>
