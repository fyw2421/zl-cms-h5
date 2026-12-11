<script setup lang="ts">
/* 底部抽屉：视图切换与选人共用同一套壳（旧实现是 #vsSheet 与 #psSheet 两份 DOM，
   样式表按 id 分别加了 max-height / 按钮对齐 / 选中勾，这里用 sheetId 透传，省得改样式）。 */
defineProps<{
  open: boolean
  /** 必须是 vsSheet / psSheet：legacy.css 里按这两个 id 挂规则 */
  sheetId: string
  title: string
}>()

const emit = defineEmits<{ (e: 'close'): void }>()
</script>

<template>
  <div v-if="open" :id="sheetId" class="ws-sheet-mask" @click.self="emit('close')">
    <div class="ws-sheet" role="dialog" aria-modal="true" :aria-labelledby="sheetId + 'Title'">
      <h4 :id="sheetId + 'Title'">{{ title }}</h4>
      <slot />
      <button class="ws-sheet-cancel" type="button" @click="emit('close')">取消</button>
    </div>
  </div>
</template>
