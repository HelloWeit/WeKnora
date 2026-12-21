<template>
  <header class="app-header">
    <div class="title-block">
      <span class="product-name">住房公积金智能办（演示版）</span>
      <DemoBadge />
    </div>
    <div class="header-actions">
      <span class="region-summary">本轮检索范围：{{ regionDisplayName(regionStore.region) }}</span>
    </div>
  </header>
</template>

<script setup lang="ts">
import DemoBadge from '../common/DemoBadge.vue'
import { useRegionStore } from '../../stores/region'
import { regionDisplayName } from '../../utils/regionMatcher'

const regionStore = useRegionStore()
</script>

<style scoped>
.app-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 20px;
  background: #fff;
  border-bottom: 1px solid #e7e9ee;
}

.title-block {
  display: flex;
  align-items: center;
  gap: 10px;
}

.product-name {
  font-size: 17px;
  font-weight: 600;
  color: #1a1f2e;
}

.header-actions {
  font-size: 13px;
  color: #666;
}
</style>
