<script setup lang="ts">
import { computed, ref } from 'vue'
import { citizenText } from '../guide/publicText'
import type { Prompt, PromptAnswer } from '../guide/shape'
const props = defineProps<{ prompt: Prompt; busy: boolean }>()
const emit = defineEmits<{ answer: [value: PromptAnswer] }>()
const selected = ref<string[]>([]),
  free = ref(''),
  values = ref<Record<string, string>>({})
const valid = computed(() =>
  props.prompt.fields.length
    ? props.prompt.fields.every((f) => !f.required || values.value[f.name]?.trim())
    : selected.value.length > 0 || free.value.trim().length > 0,
)
function pick(option: string) {
  selected.value = props.prompt.multiple
    ? selected.value.includes(option)
      ? selected.value.filter((v) => v !== option)
      : [...selected.value, option]
    : [option]
}
function submit() {
  if (!valid.value) return
  const answer: PromptAnswer = {}
  if (selected.value.length) answer.selected = selected.value
  if (free.value.trim()) answer.text = free.value
  if (props.prompt.fields.length)
    answer.values = Object.fromEntries(Object.entries(values.value).filter(([, v]) => v.trim()))
  emit('answer', answer)
}
</script>
<template>
  <form class="prompt-box" @submit.prevent="submit">
    <strong>{{ prompt.question }}</strong>
    <div v-if="prompt.options.length" class="choices">
      <button
        v-for="opt in prompt.options"
        :key="opt"
        type="button"
        :aria-pressed="selected.includes(opt)"
        @click="pick(opt)"
      >
        {{ citizenText(opt) }}
      </button>
    </div>
    <label v-if="prompt.free"
      >补充导办信息<input v-model="free" maxlength="180" placeholder="仅填写办理事项、地区或情形"
    /></label>
    <label v-for="f in prompt.fields" :key="f.name"
      >{{ f.label }}
      <select v-model="values[f.name]">
        <option value="">请选择</option>
        <option v-for="o in f.options" :key="o" :value="o">{{ citizenText(o) }}</option>
      </select>
    </label>
    <div class="choices">
      <button class="confirm" type="submit" :disabled="!valid || busy">确认选择</button
      ><button type="button" :disabled="busy" @click="emit('answer', { declined: true })">
        跳过
      </button>
    </div>
  </form>
</template>
