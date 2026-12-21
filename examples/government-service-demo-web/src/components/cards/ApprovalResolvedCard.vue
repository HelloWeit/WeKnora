<template>
  <div class="approval-card resolved" :class="`outcome-${entry.outcome}`">
    <div class="approval-header">
      <span class="approval-title">人工复核（演示）</span>
      <span class="approval-status">{{ statusLabel }}</span>
    </div>
    <div class="approval-fields">
      <div v-if="entry.matterName" class="approval-field"><span class="label">事项</span>{{ entry.matterName }}</div>
      <div v-if="entry.region" class="approval-field"><span class="label">办理地区</span>{{ entry.region }}</div>
    </div>
    <p class="approval-reason">{{ reasonText }}</p>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { ApprovalResolvedEntry } from '../../derivation/types'

const props = defineProps<{ entry: ApprovalResolvedEntry }>()

const statusLabel = computed(() => {
  switch (props.entry.outcome) {
    case 'rejected':
      return '已退回'
    case 'timed_out':
      return '复核超时'
    case 'canceled':
      return '复核已取消'
    case 'exec_failed':
      return '模拟提交执行失败'
    default:
      return '已处理'
  }
})

const reasonText = computed(() => {
  if (props.entry.outcome === 'rejected') {
    return props.entry.reason && props.entry.reason !== 'tool execution rejected by user'
      ? `退回原因：${props.entry.reason}`
      : '退回原因：审核人员未通过，未生成受理编号。'
  }
  if (props.entry.outcome === 'timed_out') return '复核超时未处理，未生成受理编号。'
  if (props.entry.outcome === 'canceled') return '复核已取消，未生成受理编号。'
  return '模拟提交执行失败，未生成受理编号，这不代表人工审核退回。'
})
</script>

<style scoped>
.approval-card {
  border: 1px solid #e7e9ee;
  border-radius: 10px;
  background: #fff;
  padding: 14px 16px;
  margin: 8px 0;
}

.outcome-rejected {
  border-color: #fbc4c4;
  background: #fef4f4;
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
  background: #fde2e2;
  color: #d54941;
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

.approval-reason {
  font-size: 13px;
  color: #666;
  margin: 0;
}
</style>
