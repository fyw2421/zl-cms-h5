<script setup lang="ts">
import { computed, ref } from 'vue'
import { fileSize } from '../lib/upload'
import type { AttachItem } from '../lib/upload'

/* 附件列表 + 选择入口。上传动作由父组件做（要知道 objectId、要串行、要 toast），
   这里只负责把选中的文件交出去、把已有附件画出来。 */
const props = defineProps<{
  files: AttachItem[]
  limit: number
  uploading: boolean
}>()

const emit = defineEmits<{
  (e: 'add', files: File[]): void
  (e: 'remove', index: number): void
}>()

const input = ref<HTMLInputElement | null>(null)

const full = computed(() => props.files.length >= props.limit)

function pick(): void {
  if (full.value || props.uploading) return
  input.value?.click()
}

function onChange(ev: Event): void {
  const el = ev.target as HTMLInputElement
  const files = Array.prototype.slice.call(el.files || []) as File[]
  el.value = ''
  if (files.length) emit('add', files)
}

function viewable(f: AttachItem): boolean {
  return /^(image|video)\//.test(f.mime || '') || /\.(png|jpe?g|gif|webp|bmp|mp4|mov|m4v|webm)$/i.test(f.name || '')
}
</script>

<template>
  <div v-if="props.files.length" class="mf-att">
    <div v-for="(f, i) in props.files" :key="f.id || f.name + i" class="mf-att-i">
      <span class="nm">{{ f.name }}</span>
      <span class="sz">{{ fileSize(f.size) }}</span>
      <span class="ops">
        <a v-if="f.url" :href="f.url" target="_blank" rel="noopener">{{ viewable(f) ? '预览' : '下载' }}</a>
        <button type="button" @click="emit('remove', i)">删除</button>
      </span>
    </div>
  </div>
  <button class="mf-att-add" type="button" :disabled="full || props.uploading" @click="pick">
    {{ props.uploading ? '上传中…' : full ? '已达上限' : '＋ 选择文件' }}
  </button>
  <div class="mf-att-tip">单个 ≤50MB，最多 {{ props.limit }} 个；可执行与脚本类文件不允许上传。</div>
  <input ref="input" type="file" multiple hidden @change="onChange">
</template>
