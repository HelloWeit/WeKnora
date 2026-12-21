<template>
  <div class="bootstrap-error-screen">
    <div class="bootstrap-error-card">
      <t-icon name="error-circle" class="bootstrap-error-icon" />
      <h1>演示会话建立失败</h1>
      <p>{{ message }}</p>
      <t-button theme="primary" @click="emit('retry')">重试</t-button>
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{ message: string }>()
const emit = defineEmits<{ retry: [] }>()
</script>

<style scoped>
.bootstrap-error-screen {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.bootstrap-error-card {
  max-width: 480px;
  background: #fff;
  border-radius: 12px;
  padding: 32px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.08);
  text-align: center;
}

.bootstrap-error-icon {
  font-size: 40px;
  color: #e34d59;
  margin-bottom: 12px;
}

h1 {
  font-size: 18px;
  margin: 0 0 12px;
}

p {
  color: #333;
  line-height: 1.6;
  margin-bottom: 16px;
}
</style>
