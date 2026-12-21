<template>
  <div v-if="visible" class="material-package-choice">
    <button type="button" class="package-option" @click="choose('complete')">
      <span class="option-title">A 提交完整材料包</span>
      <span class="option-desc">四项材料齐全</span>
    </button>
    <button type="button" class="package-option" @click="choose('incomplete')">
      <span class="option-title">B 提交异常材料包</span>
      <span class="option-desc">缺少租金缴纳证明、无房证明信息不一致</span>
    </button>
  </div>
</template>

<script setup lang="ts">
// government-service-demo-web-polish design.md D2 / spec.md「材料提交（群众）
// 与材料核验（审核人员）是两个独立动作」：点击只调用 submitMaterialPackage，
// 这是纯本地 UI 记录，不发消息、不开 SSE（conversation.ts 已保证）。
// 展示条件全部来自已有派生状态 + materialWorkflowUi，不解析模型自然语言。
import { computed } from 'vue'
import { useConversationStore } from '../../stores/conversation'
import type { MaterialPackage } from '../../types/protocol'

const conversationStore = useConversationStore()

const visible = computed(() => {
  const matter = conversationStore.derived.latestMatter
  if (!matter) return false
  if (matter.card.status !== 'matched') return false
  if (matter.region !== '西安市') return false
  if (matter.matter_code !== 'GJJ_RENT_WITHDRAWAL') return false
  const workflow = conversationStore.materialWorkflowUi
  if (workflow.confirmedMatterKey !== matter.card.id) return false
  if (conversationStore.isStreaming) return false
  if (workflow.materialSubmissionRecord != null) return false
  if (conversationStore.derived.overallMaterialStatus != null) return false
  return true
})

function choose(pkg: MaterialPackage): void {
  conversationStore.submitMaterialPackage(pkg)
}
</script>

<style scoped>
.material-package-choice {
  display: flex;
  gap: 10px;
  margin: 8px 0 4px;
}

.package-option {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  border: 1px solid #cfe0ff;
  background: #f3f7ff;
  border-radius: 10px;
  padding: 10px 14px;
  cursor: pointer;
  text-align: left;
  font-family: inherit;
}

.package-option:hover {
  border-color: #2563eb;
  background: #eaf1ff;
}

.option-title {
  font-size: 13px;
  font-weight: 600;
  color: #1a1f2e;
}

.option-desc {
  font-size: 12px;
  color: #666;
}
</style>
