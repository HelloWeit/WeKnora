<template>
  <div class="progress-timeline">
    <h3>办理进度</h3>
    <ul>
      <li v-for="step in steps" :key="step.key" :class="`status-${step.status}`">
        <span class="dot" />
        <span class="step-label">{{ stepLabel(step.key) }}</span>
        <span class="step-status">{{ stepStatusLabel(step.status) }}</span>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useConversationStore } from '../../stores/conversation'
import type { ProgressStep, ProgressStepStatus } from '../../derivation/types'

const conversationStore = useConversationStore()
const steps = computed(() => conversationStore.derived.progress)

function stepLabel(key: ProgressStep['key']): string {
  const map: Record<ProgressStep['key'], string> = {
    understanding: '诉求理解',
    policy_check: '政策核对',
    matter_matched: '事项匹配',
    material_check: '材料核验',
    human_review: '人工审核',
    accepted: '模拟受理',
  }
  return map[key]
}

function stepStatusLabel(status: ProgressStepStatus): string {
  const map: Record<ProgressStepStatus, string> = {
    pending: '待处理',
    awaiting_confirmation: '待确认',
    in_progress: '进行中',
    done: '已完成',
    needs_supplement: '待处理/需补充',
    rejected: '已退回',
    failed: '未完成',
  }
  return map[status]
}
</script>

<style scoped>
.progress-timeline {
  background: #fff;
  border: 1px solid #e7e9ee;
  border-radius: 10px;
  padding: 14px 16px;
  margin-top: 12px;
}

h3 {
  margin: 0 0 10px;
  font-size: 14px;
  color: #1a1f2e;
}

ul {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

li {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}

.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #d5d8dd;
  flex-shrink: 0;
}

.status-done .dot {
  background: #17a558;
}

.status-in_progress .dot {
  background: #2563eb;
}

.status-awaiting_confirmation .dot {
  background: #d9822b;
}

.status-needs_supplement .dot {
  background: #b8730a;
}

.status-rejected .dot,
.status-failed .dot {
  background: #d54941;
}

.step-label {
  flex: 1;
  color: #1a1f2e;
}

.step-status {
  color: #888;
  font-size: 12px;
}

.status-done .step-status {
  color: #17a558;
}

.status-rejected .step-status,
.status-failed .step-status {
  color: #d54941;
}

.status-needs_supplement .step-status {
  color: #b8730a;
}

.status-awaiting_confirmation .step-status {
  color: #d9822b;
}
</style>
