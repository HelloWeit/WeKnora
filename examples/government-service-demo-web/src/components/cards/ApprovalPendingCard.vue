<template>
  <div class="approval-card pending">
    <div class="approval-header">
      <span class="approval-title">人工复核（演示）</span>
      <span class="approval-status">等待审核</span>
    </div>
    <div class="approval-fields">
      <div v-if="entry.matterName" class="approval-field"><span class="label">事项</span>{{ entry.matterName }}</div>
      <div v-if="entry.region" class="approval-field"><span class="label">办理地区</span>{{ entry.region }}</div>
      <div v-if="entry.materialSummary" class="approval-field">
        <span class="label">材料核验</span>{{ entry.materialSummary }}
      </div>
    </div>
    <div class="approval-warning">审批处理中，请勿刷新或关闭本页面，否则将无法继续为您处理这次操作。</div>
    <div class="approval-actions">
      <t-button size="small" theme="default" :disabled="submitting" @click="resolve('reject')">退回补充</t-button>
      <t-button size="small" theme="primary" :disabled="submitting" @click="resolve('approve')">确认通过</t-button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { MessagePlugin } from 'tdesign-vue-next'
import type { ApprovalPendingEntry } from '../../derivation/types'
import { useConversationStore } from '../../stores/conversation'

const props = defineProps<{ entry: ApprovalPendingEntry }>()
const conversationStore = useConversationStore()
const submitting = ref(false)

async function resolve(decision: 'approve' | 'reject') {
  if (submitting.value) return
  submitting.value = true
  try {
    await conversationStore.resolveApproval(props.entry.pendingId, decision)
  } catch (err) {
    MessagePlugin.error(err instanceof Error ? err.message : '提交审批决定失败')
  } finally {
    submitting.value = false
  }
}
</script>

<style scoped>
.approval-card {
  border: 1px solid #ffd889;
  border-radius: 10px;
  background: #fffaf0;
  padding: 14px 16px;
  margin: 8px 0;
}

.approval-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.approval-title {
  font-weight: 600;
  font-size: 14px;
  color: #1a1f2e;
}

.approval-status {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 999px;
  background: #fff3d6;
  color: #b8730a;
}

.approval-fields {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 8px;
  font-size: 13px;
}

.label {
  color: #888;
  margin-right: 8px;
}

.approval-warning {
  font-size: 12px;
  color: #b8730a;
  margin-bottom: 10px;
}

.approval-actions {
  display: flex;
  gap: 8px;
}
</style>
