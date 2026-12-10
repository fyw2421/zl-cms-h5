<script setup lang="ts">
/* 工时数字：0 按空显示（服务端 0 表示未填，不该让用户看到「0h」以为是填过的） */
const props = defineProps<{
  modelValue: number | null
  aria: string
}>()

const emit = defineEmits<{ (e: 'update:modelValue', v: number): void }>()

function onInput(ev: Event): void {
  const v = (ev.target as HTMLInputElement).value
  emit('update:modelValue', v === '' ? 0 : Number(v))
}
</script>

<template>
  <label class="mf-numwrap">
    <input
      class="mf-input"
      type="number"
      step="0.5"
      min="0"
      max="1000"
      inputmode="decimal"
      placeholder="0"
      :aria-label="aria"
      :value="props.modelValue == null || props.modelValue === 0 ? '' : props.modelValue"
      @input="onInput"
    >
    <em>h</em>
  </label>
</template>
