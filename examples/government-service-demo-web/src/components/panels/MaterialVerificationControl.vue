<template>
  <div class="material-verification-control">
    <h3>材料核验</h3>
    <t-button
      size="small"
      block
      :theme="state === 'ready' ? 'primary' : 'default'"
      :loading="state === 'checking'"
      :disabled="!clickable"
      @click="onClick"
    >
      {{ label }}
    </t-button>
  </div>
</template>

<script setup lang="ts">
// government-service-demo-web-polish design.md D2 / spec.md「核验材料按钮的状态
// 驱动展示」：五态渲染委托给纯函数 materialVerificationState（见同名 utils 文件），
// 这里只负责展示与点击派发，不重新判定业务状态。
import { computed } from 'vue'
import { useConversationStore } from '../../stores/conversation'
import {
  MATERIAL_VERIFICATION_LABEL,
  isMaterialVerificationClickable,
  materialVerificationState,
} from '../../utils/materialVerificationState'

const conversationStore = useConversationStore()

const state = computed(() =>
  materialVerificationState(conversationStore.materialWorkflowUi, conversationStore.derived.overallMaterialStatus),
)

const label = computed(() => MATERIAL_VERIFICATION_LABEL[state.value])
const clickable = computed(() => isMaterialVerificationClickable(state.value, conversationStore.isStreaming))

function onClick() {
  if (!clickable.value) return
  conversationStore.triggerMaterialCheck()
}
</script>

<style scoped>
.material-verification-control {
  background: #fff;
  border: 1px solid #e7e9ee;
  border-radius: 10px;
  padding: 14px 16px;
  margin-top: 12px;
}

h3 {
  margin: 0 0 10px;
  font-size: 14px;
  color: #1a1f2e;
}
</style>
