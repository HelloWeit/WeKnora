<template>
  <div class="workbench">
    <AppHeader />
    <div class="workbench-body">
      <section class="left-column">
        <h2 class="column-heading">群众办事区</h2>
        <div v-if="conversationStore.streamError && !errorDismissed" class="stream-error-banner">
          <span>{{ conversationStore.streamError }}</span>
          <button type="button" class="dismiss-btn" @click="errorDismissed = true">关闭</button>
        </div>
        <MessageList
          :entries="conversationStore.derived.timeline"
          :is-streaming="conversationStore.isStreaming"
          :material-submission-record="conversationStore.materialWorkflowUi.materialSubmissionRecord"
          @card-action="onCardAction"
        />
        <QuickReplyChips @send="onSend" />
        <ChatInput :is-streaming="conversationStore.isStreaming" @send="onSend" @stop="conversationStore.stopGeneration" />
      </section>
      <aside class="right-column">
        <h2 class="column-heading">审核人员工作区（演示）</h2>
        <StatusPanel />
        <MaterialVerificationControl />
        <ProgressTimeline />
        <DemoControlPanel />
      </aside>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import AppHeader from '../components/layout/AppHeader.vue'
import MessageList from '../components/chat/MessageList.vue'
import QuickReplyChips from '../components/chat/QuickReplyChips.vue'
import ChatInput from '../components/chat/ChatInput.vue'
import StatusPanel from '../components/panels/StatusPanel.vue'
import MaterialVerificationControl from '../components/panels/MaterialVerificationControl.vue'
import ProgressTimeline from '../components/panels/ProgressTimeline.vue'
import DemoControlPanel from '../components/panels/DemoControlPanel.vue'
import { useConversationStore } from '../stores/conversation'
import type { DemoCardAction } from '../types/protocol'

const conversationStore = useConversationStore()

const errorDismissed = ref(false)
watch(
  () => conversationStore.streamError,
  (err) => {
    if (err) errorDismissed.value = false
  },
)

function onSend(text: string) {
  conversationStore.sendMessage(text)
}

function onCardAction(action: DemoCardAction) {
  conversationStore.sendCardAction(action)
}

</script>

<style scoped>
.workbench {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.workbench-body {
  flex: 1;
  display: flex;
  min-height: 0;
}

.left-column {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid #e7e9ee;
  background: #f9fafb;
}

.right-column {
  width: 320px;
  flex-shrink: 0;
  padding: 16px;
  overflow-y: auto;
  background: #f5f7fa;
}

.column-heading {
  margin: 0;
  padding: 12px 20px;
  font-size: 13px;
  font-weight: 600;
  color: #555;
  letter-spacing: 0.02em;
}

.right-column .column-heading {
  padding: 0 0 10px;
}

.stream-error-banner {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  margin: 0 20px 8px;
  padding: 8px 12px;
  border-radius: 8px;
  background: #fde2e2;
  color: #b3261e;
  font-size: 12px;
  line-height: 1.5;
}

.stream-error-banner .dismiss-btn {
  flex-shrink: 0;
  border: none;
  background: none;
  color: #b3261e;
  font-size: 12px;
  cursor: pointer;
  text-decoration: underline;
  padding: 0;
}

@media (max-width: 1024px) {
  .workbench-body {
    flex-direction: column;
  }

  .right-column {
    width: auto;
  }
}
</style>
