<template>
  <UserMessageBubble v-if="entry.kind === 'user_message'" :content="entry.content" />
  <AssistantTextBubble v-else-if="entry.kind === 'assistant_text'" :content="entry.content" />

  <MatterConfirmationCard
    v-else-if="entry.kind === 'mcp_card' && entry.cardType === 'matter_confirmation'"
    :payload="entry.payload"
    @action="(a) => emit('card-action', a)"
  />
  <MaterialCheckCard
    v-else-if="entry.kind === 'mcp_card' && entry.cardType === 'material_check'"
    :payload="entry.payload"
    @action="(a) => emit('card-action', a)"
  />
  <ApplicationStatusCard
    v-else-if="entry.kind === 'mcp_card' && entry.cardType === 'application_status'"
    :payload="entry.payload"
  />

  <PolicyReferenceCard
    v-else-if="entry.kind === 'policy_reference'"
    :entry="entry"
  />

  <ApprovalPendingCard v-else-if="entry.kind === 'approval_pending'" :entry="entry" />
  <ApprovalResolvedCard v-else-if="entry.kind === 'approval_resolved'" :entry="entry" />
  <PendingUnrecoverableCard v-else-if="entry.kind === 'pending_unrecoverable'" />
</template>

<script setup lang="ts">
import type { TimelineEntry } from '../../derivation/types'
import type { DemoCardAction } from '../../types/protocol'
import UserMessageBubble from '../cards/UserMessageBubble.vue'
import AssistantTextBubble from '../cards/AssistantTextBubble.vue'
import MatterConfirmationCard from '../cards/MatterConfirmationCard.vue'
import MaterialCheckCard from '../cards/MaterialCheckCard.vue'
import ApplicationStatusCard from '../cards/ApplicationStatusCard.vue'
import PolicyReferenceCard from '../cards/PolicyReferenceCard.vue'
import ApprovalPendingCard from '../cards/ApprovalPendingCard.vue'
import ApprovalResolvedCard from '../cards/ApprovalResolvedCard.vue'
import PendingUnrecoverableCard from '../cards/PendingUnrecoverableCard.vue'

defineProps<{ entry: TimelineEntry }>()
const emit = defineEmits<{ 'card-action': [DemoCardAction] }>()
</script>
