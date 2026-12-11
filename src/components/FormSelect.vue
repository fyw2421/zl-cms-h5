<script setup lang="ts">
import { computed } from 'vue'
import type { OptPair } from '../api/bug'

/* 表单里的选择器：外观沿用列表筛选用的一套（灰底 + 值 + ⌄ + 透明原生 select），
   额外处理一件事——当前值不在候选里时补一条「（不在候选）」，
   否则服务端给了个已下线的模块，整格会显示成空，用户以为没填。 */
const props = defineProps<{
  modelValue: string | number | null
  options: OptPair[]
  emptyLabel: string
  /** 以数字提交（ID 类字段），空值给 null */
  num?: boolean
}>()

const emit = defineEmits<{
  (e: 'update:modelValue', v: string | number | null): void
  (e: 'picked', label: string): void
}>()

const has = computed(() => props.modelValue !== '' && props.modelValue !== null && props.modelValue !== undefined)

const list = computed<OptPair[]>(() => {
  const arr = (props.options || []).slice()
  if (has.value && !arr.some((x) => String(x[0]) === String(props.modelValue))) {
    arr.unshift([String(props.modelValue), String(props.modelValue) + '（不在候选）'])
  }
  return arr
})

const text = computed(() => {
  if (!has.value) return props.emptyLabel
  const hit = list.value.filter((x) => String(x[0]) === String(props.modelValue))[0]
  return hit ? hit[1] : String(props.modelValue)
})

function onChange(ev: Event): void {
  const el = ev.target as HTMLSelectElement
  const raw = el.value
  const label = el.selectedIndex >= 0 ? String(el.options[el.selectedIndex].textContent || '') : ''
  if (props.num) emit('update:modelValue', raw === '' ? null : Number(raw))
  else emit('update:modelValue', raw)
  emit('picked', raw === '' ? '' : label)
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
    <select class="picker-native" :aria-label="emptyLabel" :value="has ? String(modelValue) : ''" @change="onChange">
      <option value="">{{ emptyLabel }}</option>
      <option v-for="o in list" :key="o[0]" :value="o[0]">{{ o[1] }}</option>
    </select>
  </label>
</template>
