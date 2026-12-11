<script setup lang="ts">
/* 二次确认弹窗：删除这类不可撤销的动作必须停一下。
   样式沿用旧实现的 .modal-mask / .modal（不是新画一套），保持和其余弹层同一语言。 */
const props = defineProps<{
  open: boolean
  title: string
  text: string
  okLabel?: string
  danger?: boolean
  busy?: boolean
}>()

const emit = defineEmits<{ (e: 'ok'): void; (e: 'cancel'): void }>()
</script>

<template>
  <div v-if="props.open" class="modal-mask" role="dialog" aria-modal="true" @click.self="emit('cancel')">
    <div class="modal">
      <h3>{{ props.title }}</h3>
      <p>{{ props.text }}</p>
      <div class="modal-btns">
        <button class="cancel" type="button" @click="emit('cancel')">取消</button>
        <button class="ok" :class="{ danger: props.danger }" type="button" :disabled="props.busy" @click="emit('ok')">
          {{ props.busy ? '处理中…' : props.okLabel || '确定' }}
        </button>
      </div>
    </div>
  </div>
</template>
