<template>
  <div class="mcp-card" :class="`status-${status}`">
    <div class="mcp-card-header">
      <span class="mcp-card-title">{{ title }}</span>
      <span class="mcp-card-status">{{ statusLabel }}</span>
    </div>
    <div class="mcp-card-body">
      <slot />
    </div>
    <div v-if="fields && fields.length" class="mcp-card-fields">
      <div v-for="f in fields" :key="f.label" class="mcp-card-field">
        <span class="field-label">{{ f.label }}</span>
        <span class="field-value">{{ f.value }}</span>
      </div>
    </div>
    <slot name="extra" />
    <div v-if="actions && actions.length" class="mcp-card-actions">
      <t-button
        v-for="a in actions"
        :key="a.id"
        :theme="a.kind === 'confirm' || a.kind === 'submit_review' ? 'primary' : 'default'"
        size="small"
        @click="emit('action', a)"
      >
        {{ a.label }}
      </t-button>
    </div>
    <div class="mcp-card-demo-notice">演示版模拟数据，{{ notice || '未向真实政务系统提交。' }}</div>
  </div>
</template>

<script setup lang="ts">
import type { DemoCardAction, DemoCardField } from '../../types/protocol'

defineProps<{
  title: string
  status: string
  statusLabel: string
  fields?: DemoCardField[]
  actions?: DemoCardAction[]
  notice?: string
}>()

const emit = defineEmits<{ action: [DemoCardAction] }>()
</script>

<style scoped>
.mcp-card {
  border: 1px solid #e7e9ee;
  border-radius: 10px;
  background: #fff;
  padding: 14px 16px;
  margin: 8px 0;
}

.mcp-card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.mcp-card-title {
  font-weight: 600;
  font-size: 14px;
  color: #1a1f2e;
}

.mcp-card-status {
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 999px;
  background: #f2f3f5;
  color: #666;
}

.status-matched .mcp-card-status,
.status-passed .mcp-card-status,
.status-accepted .mcp-card-status {
  background: #e3f9e9;
  color: #17a558;
}

.status-needs_supplement .mcp-card-status,
.status-unmatched .mcp-card-status {
  background: #fff3d6;
  color: #b8730a;
}

.mcp-card-fields {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-bottom: 8px;
}

.mcp-card-field {
  display: flex;
  gap: 8px;
  font-size: 13px;
}

.field-label {
  color: #888;
  min-width: 96px;
}

.field-value {
  color: #1a1f2e;
}

.mcp-card-actions {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}

.mcp-card-demo-notice {
  margin-top: 10px;
  font-size: 11px;
  color: #b8730a;
}
</style>
