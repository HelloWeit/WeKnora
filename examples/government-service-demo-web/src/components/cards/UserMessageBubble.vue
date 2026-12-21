<template>
  <div class="user-message-row">
    <div class="user-bubble">{{ content }}</div>
  </div>
</template>

<script setup lang="ts">
defineProps<{ content: string }>()
</script>

<style scoped>
.user-message-row {
  display: flex;
  justify-content: flex-end;
  margin: 6px 0;
}

.user-bubble {
  background: #2563eb;
  color: #fff;
  padding: 8px 14px;
  border-radius: 12px 12px 2px 12px;
  max-width: 70%;
  font-size: 14px;
  line-height: 1.5;
  white-space: pre-wrap;
}
</style>
