<template>
  <div class="policy-card">
    <div class="policy-card-header">
      <span class="policy-title">政策引用</span>
      <span class="policy-scope">本轮检索范围：{{ regionDisplayName(entry.region) }}</span>
    </div>
    <ul class="policy-list">
      <li v-for="(item, idx) in entry.items" :key="`${item.knowledgeId}-${idx}`">
        <div class="policy-item-title">{{ item.knowledgeTitle }}</div>
        <div v-if="item.snippet" class="policy-item-snippet">{{ truncate(item.snippet) }}</div>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import type { PolicyReferenceEntry } from '../../derivation/types'
import { regionDisplayName } from '../../utils/regionMatcher'

defineProps<{ entry: PolicyReferenceEntry }>()
function truncate(text: string): string {
  return text.length > 120 ? `${text.slice(0, 120)}…` : text
}
</script>

<style scoped>
.policy-card {
  border: 1px solid #e7e9ee;
  border-radius: 10px;
  background: #fafbfc;
  padding: 12px 16px;
  margin: 8px 0;
}

.policy-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.policy-title {
  font-weight: 600;
  font-size: 13px;
  color: #1a1f2e;
}

.policy-scope {
  font-size: 12px;
  color: #666;
}

.policy-list {
  list-style: none;
  margin: 0 0 10px;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.policy-item-title {
  font-size: 13px;
  font-weight: 500;
  color: #1a1f2e;
}

.policy-item-snippet {
  font-size: 12px;
  color: #666;
  line-height: 1.5;
  margin-top: 2px;
}
</style>
