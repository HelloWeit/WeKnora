<template>
  <div class="pending-unrecoverable-card">
    <div class="title">上一轮处理未完成</div>
    <p>
      刷新页面前有一次人工复核尚未得到结果，出于平台限制无法在刷新后继续操作。
      请使用下方演示控制面板的“重置演示会话”重新开始。
    </p>
  </div>
</template>

<script setup lang="ts">
// design.md D6/D10：审批仍处于 pending 状态时刷新的诚实降级展示，
// 不展示"确认通过"/"退回补充"按钮（没有可用的 pending_id）。
</script>

<style scoped>
.pending-unrecoverable-card {
  border: 1px dashed #c5c9d1;
  border-radius: 10px;
  background: #f7f8fa;
  padding: 14px 16px;
  margin: 8px 0;
}

.title {
  font-weight: 600;
  font-size: 14px;
  color: #1a1f2e;
  margin-bottom: 6px;
}

p {
  font-size: 13px;
  color: #666;
  line-height: 1.6;
  margin: 0;
}
</style>
