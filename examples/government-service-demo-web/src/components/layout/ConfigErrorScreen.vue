<template>
  <div class="config-error-screen">
    <div class="config-error-card">
      <t-icon name="error-circle" class="config-error-icon" />
      <h1>演示前端配置缺失</h1>
      <p>{{ message }}</p>
      <p class="hint">
        请在部署环境提供 <code>public/config.js</code>（参考
        <code>public/config.example.js</code>），不支持在页面内录入令牌或密钥。
      </p>
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{ message: string }>()
</script>

<style scoped>
.config-error-screen {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.config-error-card {
  max-width: 480px;
  background: #fff;
  border-radius: 12px;
  padding: 32px;
  box-shadow: 0 4px 24px rgba(0, 0, 0, 0.08);
  text-align: center;
}

.config-error-icon {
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
}

.hint {
  color: #888;
  font-size: 13px;
}

code {
  background: #f2f3f5;
  padding: 2px 6px;
  border-radius: 4px;
}
</style>
