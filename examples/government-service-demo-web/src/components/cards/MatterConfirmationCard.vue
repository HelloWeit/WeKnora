<template>
  <McpCardBase
    :title="payload.card.title"
    :status="payload.card.status"
    :status-label="statusLabel"
    :fields="payload.card.fields"
    :actions="availableActions"
    :notice="payload.notice"
    @action="(a) => emit('action', a)"
  >
    <p class="summary">{{ payload.summary }}</p>
  </McpCardBase>
</template>

<script setup lang="ts">
// government-service-demo-web-polish design.md D6 / tasks.md 4.4：历史卡片继续
// 展示内容，但只有仍然满足 isActionAvailable 的 confirm 动作才可点击——一旦进入
// 材料阶段、有在途请求或已受理，这里就把 confirm 从可点动作数组里过滤掉（隐藏）。
import { computed } from 'vue'
import McpCardBase from './McpCardBase.vue'
import { useConversationStore } from '../../stores/conversation'
import { isActionAvailable } from '../../utils/actionGating'
import type { DemoCardAction, DemoProtocolPayload } from '../../types/protocol'

const props = defineProps<{ payload: DemoProtocolPayload }>()
const emit = defineEmits<{ action: [DemoCardAction] }>()

const conversationStore = useConversationStore()

const statusLabel = computed(() => (props.payload.card.status === 'matched' ? '已匹配' : '未匹配'))

const availableActions = computed(() =>
  props.payload.card.actions.filter((a) => {
    if (a.kind !== 'confirm') return true
    return isActionAvailable({
      actionKind: 'confirm',
      cardId: props.payload.card.id,
      derived: conversationStore.derived,
      workflow: conversationStore.materialWorkflowUi,
      isStreaming: conversationStore.isStreaming,
    })
  }),
)
</script>

<style scoped>
.summary {
  font-size: 13px;
  color: #333;
  line-height: 1.6;
  margin: 0 0 8px;
}
</style>
