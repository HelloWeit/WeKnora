<template>
  <McpCardBase
    :title="payload.card.title"
    :status="payload.card.status"
    status-label="已模拟受理"
    :fields="payload.card.fields"
    :notice="payload.notice"
  >
    <p class="summary">{{ payload.summary }}</p>
    <p v-if="payload.receipt_no" class="receipt-no">受理编号：{{ payload.receipt_no }}</p>
  </McpCardBase>
</template>

<script setup lang="ts">
import McpCardBase from './McpCardBase.vue'
import type { DemoProtocolPayload } from '../../types/protocol'

defineProps<{ payload: DemoProtocolPayload }>()
</script>

<style scoped>
.summary {
  font-size: 13px;
  color: #333;
  line-height: 1.6;
  margin: 0 0 8px;
}

.receipt-no {
  font-size: 14px;
  font-weight: 600;
  color: #17a558;
  margin: 0;
}
</style>
