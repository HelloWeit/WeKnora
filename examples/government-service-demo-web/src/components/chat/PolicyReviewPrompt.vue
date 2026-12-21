<template>
  <div v-if="visible" class="policy-review-prompt">
    <div class="prompt-title">请核对政策要点</div>
    <div class="prompt-text">
      请确认以上办理条件、提取额度和所需材料是否与您的实际情况一致。如有疑问，可继续在下方补充说明。
    </div>
    <t-button size="small" theme="primary" @click="conversationStore.confirmPolicyReview">
      政策已核对，继续办理
    </t-button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useConversationStore } from '../../stores/conversation'
import { useRegionStore } from '../../stores/region'
import { hasPolicyResponseEvidence } from '../../utils/policyReviewState'

const conversationStore = useConversationStore()
const regionStore = useRegionStore()

const visible = computed(
  () =>
    !conversationStore.isStreaming &&
    !conversationStore.materialWorkflowUi.policyAcknowledged &&
    regionStore.region === 'xian' &&
    conversationStore.derived.latestMatter == null &&
    hasPolicyResponseEvidence(conversationStore.derived.timeline, regionStore.region),
)
</script>

<style scoped>
.policy-review-prompt {
  border: 1px solid #bfd2ff;
  border-radius: 10px;
  background: #f3f7ff;
  padding: 12px 16px;
  margin: 8px 0;
}

.prompt-title {
  color: #1a1f2e;
  font-size: 14px;
  font-weight: 600;
  margin-bottom: 6px;
}

.prompt-text {
  color: #555;
  font-size: 13px;
  line-height: 1.6;
  margin-bottom: 10px;
}
</style>
