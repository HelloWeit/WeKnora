<template>
  <div class="demo-control-panel">
    <h3>演示辅助</h3>
    <div class="control-row">
      <span class="label">默认案例</span>
      <span class="value">西安租房提取</span>
    </div>
    <div class="control-row">
      <span class="label">人工复核（演示）</span>
      <span class="value">已开启</span>
    </div>
    <t-button size="small" theme="default" variant="outline" block class="reset-btn" @click="resetConversation">
      重置演示会话
    </t-button>
  </div>
</template>

<script setup lang="ts">
// government-service-demo-web-polish design.md D1/D6：材料包选择与"核验材料"
// 已迁到 MaterialPackageChoice.vue（左栏）/ MaterialVerificationControl.vue
// （右栏），这里只保留和演示环境相关、无业务动作的只读信息与重置入口。
import { MessagePlugin } from 'tdesign-vue-next'
import { useConversationStore } from '../../stores/conversation'

const conversationStore = useConversationStore()

async function resetConversation() {
  await conversationStore.resetConversation()
  MessagePlugin.success('已重置演示会话')
}
</script>

<style scoped>
.demo-control-panel {
  background: #fff;
  border: 1px solid #e7e9ee;
  border-radius: 10px;
  padding: 14px 16px;
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

h3 {
  margin: 0;
  font-size: 14px;
  color: #1a1f2e;
}

.control-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
}

.label {
  color: #888;
}

.value {
  color: #1a1f2e;
}

.reset-btn {
  margin-top: 4px;
}
</style>
