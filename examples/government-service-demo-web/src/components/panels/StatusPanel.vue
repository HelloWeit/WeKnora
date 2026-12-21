<template>
  <div class="status-panel">
    <h3>当前办理状态</h3>
    <div class="status-row">
      <span class="label">办理地区</span>
      <span class="value">{{ regionDisplayName(regionStore.region) }}</span>
    </div>
    <div class="status-row">
      <span class="label">当前事项</span>
      <span class="value">{{ matterName || '未匹配' }}</span>
    </div>
    <div class="status-row">
      <span class="label">材料清单</span>
      <span class="value">
        <span v-if="materials.length === 0">未核验</span>
        <span v-else>
          <span v-for="m in materials" :key="m.name" class="material-chip" :class="`chip-${m.status}`">
            {{ m.name }}
          </span>
        </span>
      </span>
    </div>
    <div class="status-row">
      <span class="label">人工复核</span>
      <span class="value" :class="{ 'human-review-pending': isHumanReviewPending }">{{ humanReviewLabel }}</span>
    </div>
    <div class="status-row">
      <span class="label">演示模式</span>
      <DemoBadge />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useConversationStore } from '../../stores/conversation'
import { useRegionStore } from '../../stores/region'
import { regionDisplayName } from '../../utils/regionMatcher'
import DemoBadge from '../common/DemoBadge.vue'

const conversationStore = useConversationStore()
const regionStore = useRegionStore()

const matterName = computed(() => conversationStore.derived.latestMatter?.matter_name)
const materials = computed(() => conversationStore.derived.materials)

// spec.md「人工复核在右栏是状态指示，不是独立操作入口」：覆盖全部七态文案，
// 只有 pending 高亮，且这里不提供任何可点击的审批操作——真正的通过/退回按钮
// 只存在于左栏对话流的 ApprovalPendingCard 上（design.md D3）。
const isHumanReviewPending = computed(() => conversationStore.derived.humanReviewStatus === 'pending')

const humanReviewLabel = computed(() => {
  switch (conversationStore.derived.humanReviewStatus) {
    case 'pending':
      return '待处理'
    case 'approved':
      return '已通过'
    case 'rejected':
      return '已退回'
    case 'timed_out':
      return '已超时'
    case 'canceled':
      return '已取消'
    case 'exec_failed':
      return '执行失败'
    default:
      return '未开始'
  }
})
</script>

<style scoped>
.status-panel {
  background: #fff;
  border: 1px solid #e7e9ee;
  border-radius: 10px;
  padding: 14px 16px;
}

h3 {
  margin: 0 0 10px;
  font-size: 14px;
  color: #1a1f2e;
}

.status-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  font-size: 13px;
  padding: 5px 0;
  border-bottom: 1px dashed #f0f1f3;
}

.status-row:last-child {
  border-bottom: none;
}

.label {
  color: #888;
  min-width: 70px;
  flex-shrink: 0;
}

.value {
  color: #1a1f2e;
  flex: 1;
}

.material-chip {
  display: inline-block;
  font-size: 11px;
  padding: 1px 6px;
  border-radius: 999px;
  background: #f2f3f5;
  color: #666;
  margin: 0 4px 4px 0;
}

.chip-passed {
  background: #e3f9e9;
  color: #17a558;
}

.chip-missing,
.chip-failed {
  background: #fde2e2;
  color: #d54941;
}

.human-review-pending {
  color: #b8730a;
  font-weight: 600;
}
</style>
