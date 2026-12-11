<script setup lang="ts">
import type { Opt } from '../features/lists'

/* 条件控件：外层看得见的是「灰底 + 值 + ⌄」，真正的 <select> 是全透明铺满整块的原生控件。
   这样手机上点开的是系统选择器（滚动惯性、无障碍都跟系统一致），不用自己造轮子。
   没有 options 时退化成「按钮」：点一下交给父级开抽屉（指派人 43 人选、状态多选场景）。 */
const props = defineProps<{
  text: string
  isSet?: boolean
  value?: string
  options?: Opt[]
  emptyLabel?: string
  aria?: string
  /** 按钮形态：不渲染 select，点击只 emit click */
  picker?: boolean
  /** 给数值文本挂 id：旧样式表里有几条规则是按 id 写的（如 #mfViewText） */
  textId?: string
}>()

const emit = defineEmits<{
  (e: 'update:value', v: string): void
  (e: 'click'): void
}>()

function onChange(ev: Event): void {
  emit('update:value', (ev.target as HTMLSelectElement).value)
}

function onClick(): void {
  if (props.picker) emit('click')
}
</script>

<template>
  <label class="ws-pick" @click="onClick">
    <span class="picker-val" :id="textId" :class="{ 'is-empty': !props.isSet }">{{ text }}</span>
    <span class="picker-arrow" aria-hidden="true">
      <svg viewBox="0 0 24 24">
        <path
          d="M6 9l6 6 6-6"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </span>
    <select
      v-if="!picker"
      class="picker-native"
      :aria-label="aria || text"
      :value="value || ''"
      @change="onChange"
    >
      <option value="">{{ emptyLabel || text }}</option>
      <option v-for="o in options || []" :key="o[0]" :value="o[0]">{{ o[1] }}</option>
    </select>
  </label>
</template>
