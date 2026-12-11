<script setup lang="ts">
import { computed } from 'vue'
import { bugDtIn, bugDtOut, bugDtText } from '../features/bug'

/* 时间字段：看得见的是「2026-12-08 10:20」，点开的是系统 datetime-local 选择器。
   服务端存 'YYYY-MM-DD HH:mm:ss'，控件要 'YYYY-MM-DDTHH:mm'，转换统一走 features/bug。 */
const props = defineProps<{
  modelValue: string
  emptyLabel: string
}>()

const emit = defineEmits<{ (e: 'update:modelValue', v: string): void }>()

const has = computed(() => !!props.modelValue)
const text = computed(() => (has.value ? bugDtText(props.modelValue) : props.emptyLabel))

function onChange(ev: Event): void {
  emit('update:modelValue', bugDtOut((ev.target as HTMLInputElement).value))
}
</script>

<template>
  <label class="ws-pick">
    <span class="picker-val" :class="{ 'is-empty': !has }">{{ text }}</span>
    <span class="picker-arrow" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </span>
    <input
      class="picker-native"
      type="datetime-local"
      :aria-label="emptyLabel"
      :value="bugDtIn(modelValue)"
      @change="onChange"
    >
  </label>
</template>
