<template>
  <div class="chat-input-bar">
    <t-textarea
      v-model="text"
      placeholder="请输入一句话，例如：我在西安缴存公积金，现在租房，想申请提取"
      :autosize="{ minRows: 1, maxRows: 4 }"
      @keydown.enter.exact.prevent="submit"
    />
    <t-button v-if="!isStreaming" theme="primary" :disabled="!text.trim()" @click="submit">发送</t-button>
    <t-button v-else theme="danger" variant="outline" @click="emit('stop')">停止</t-button>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{ isStreaming: boolean }>()
const emit = defineEmits<{ send: [string]; stop: [] }>()

const text = ref('')

function submit() {
  if (props.isStreaming) return
  const value = text.value.trim()
  if (!value) return
  emit('send', value)
  text.value = ''
}
</script>

<style scoped>
.chat-input-bar {
  display: flex;
  align-items: flex-end;
  gap: 10px;
  padding: 12px 20px;
  border-top: 1px solid #e7e9ee;
  background: #fff;
}

.chat-input-bar :deep(.t-textarea) {
  flex: 1;
}
</style>
