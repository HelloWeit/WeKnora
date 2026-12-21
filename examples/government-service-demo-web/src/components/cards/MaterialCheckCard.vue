<template>
  <McpCardBase
    :title="payload.card.title"
    :status="payload.card.status"
    :status-label="statusLabel"
    :actions="availableActions"
    :notice="payload.notice"
    @action="(a) => emit('action', a)"
  >
    <p class="summary">{{ payload.summary }}</p>
    <ul v-if="payload.materials && payload.materials.length" class="material-list">
      <li v-for="m in payload.materials" :key="m.name" :class="`material-${m.status}`">
        <span class="material-name">{{ m.name }}</span>
        <span class="material-status">{{ materialStatusLabel(m.status) }}</span>
        <span v-if="m.reason" class="material-reason">{{ m.reason }}</span>
      </li>
    </ul>
  </McpCardBase>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import McpCardBase from './McpCardBase.vue'
import { useConversationStore } from '../../stores/conversation'
import { isActionAvailable, type GatableActionKind } from '../../utils/actionGating'
import type { DemoCardAction, DemoProtocolPayload, MaterialStatus } from '../../types/protocol'

const props = defineProps<{ payload: DemoProtocolPayload }>()
const emit = defineEmits<{ action: [DemoCardAction] }>()

const conversationStore = useConversationStore()

const statusLabel = computed(() => (props.payload.overall_status === 'passed' ? '核验通过' : '需补充'))

// government-service-demo-web-polish design.md D6 / tasks.md 4.4：submit_review
// 和 resubmit_complete（D4 单一恢复动作）都走同一个门控，历史卡片一旦被更新的
// 材料核验结果取代，这里就不再展示可点击的动作。
const GATED_KINDS: ReadonlySet<string> = new Set<GatableActionKind>(['submit_review', 'resubmit_complete'])

const availableActions = computed(() =>
  props.payload.card.actions.filter((a) => {
    if (!GATED_KINDS.has(a.kind)) return true
    return isActionAvailable({
      actionKind: a.kind as GatableActionKind,
      cardId: props.payload.card.id,
      derived: conversationStore.derived,
      workflow: conversationStore.materialWorkflowUi,
      isStreaming: conversationStore.isStreaming,
    })
  }),
)

function materialStatusLabel(status: MaterialStatus): string {
  if (status === 'passed') return '通过'
  if (status === 'missing') return '缺失'
  return '不通过'
}
</script>

<style scoped>
.summary {
  font-size: 13px;
  color: #333;
  line-height: 1.6;
  margin: 0 0 8px;
}

.material-list {
  list-style: none;
  margin: 0 0 8px;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.material-list li {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}

.material-name {
  min-width: 96px;
  color: #1a1f2e;
}

.material-status {
  font-size: 12px;
  padding: 1px 8px;
  border-radius: 999px;
  background: #f2f3f5;
  color: #666;
}

.material-passed .material-status {
  background: #e3f9e9;
  color: #17a558;
}

.material-missing .material-status,
.material-failed .material-status {
  background: #fde2e2;
  color: #d54941;
}

.material-reason {
  color: #d54941;
  font-size: 12px;
}
</style>
