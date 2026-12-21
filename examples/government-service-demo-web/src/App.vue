<template>
  <div class="app-root">
    <ConfigErrorScreen v-if="sessionStore.configError" :message="sessionStore.configError" />
    <BootstrapErrorScreen
      v-else-if="sessionStore.bootstrapError"
      :message="sessionStore.bootstrapError"
      @retry="bootstrap"
    />
    <div v-else-if="!sessionStore.bootstrapped" class="app-loading">
      <t-loading size="large" text="正在建立演示会话…" />
    </div>
    <router-view v-else />
  </div>
</template>

<script setup lang="ts">
import { onMounted, watch } from 'vue'
import { useSessionStore } from './stores/session'
import { useConversationStore } from './stores/conversation'
import ConfigErrorScreen from './components/layout/ConfigErrorScreen.vue'
import BootstrapErrorScreen from './components/layout/BootstrapErrorScreen.vue'

const sessionStore = useSessionStore()
const conversationStore = useConversationStore()

async function bootstrap() {
  await sessionStore.bootstrap()
  if (sessionStore.bootstrapped) {
    await conversationStore.loadHistory()
  }
}

onMounted(bootstrap)

// After "重置演示会话" mints a fresh session, there's no history to replay —
// but keep the watcher generic so any future re-bootstrap also reloads history.
watch(
  () => sessionStore.sessionId,
  async (sid, prevSid) => {
    if (sid && sid !== prevSid && prevSid !== undefined) {
      await conversationStore.loadHistory()
    }
  },
)
</script>

<style>
:root {
  color-scheme: light;
}

html,
body,
#app {
  height: 100%;
  margin: 0;
}

body {
  font-family:
    -apple-system,
    BlinkMacSystemFont,
    'Segoe UI',
    'PingFang SC',
    'Microsoft YaHei',
    sans-serif;
  background: #f5f7fa;
}

.app-root {
  height: 100vh;
  min-height: 640px;
}

.app-loading {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}
</style>
