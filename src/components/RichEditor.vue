<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { sanitizeRich, stripTags } from '../lib/html'
import { toast } from '../lib/toast'

/* Bug 描述的富文本编辑区：结构、类名、快捷键都照旧实现的 .mrt 那一套，方便样式原样复用。
   两件事必须自己管，否则会踩坑：
   1. 工具栏按钮会抢焦点 —— 按下时 preventDefault，插入前再把上次选区放回去；
   2. 撤销一次「全屏取消」要把内容和脏标记一起还原，所以开全屏时通知父组件存快照。 */

const props = defineProps<{
  /** 初始内容（只在挂载与 resetToken 变化时写入，避免输入过程中重设 innerHTML 丢光标） */
  initialHtml: string
  /** 父组件用它强制重置内容（恢复草稿、切记录） */
  resetToken?: number
  /** 插图的落库动作交给父组件：这里只管选文件与插入 */
  uploadImage?: (f: File) => Promise<string>
}>()

const emit = defineEmits<{
  (e: 'update:html', html: string): void
  (e: 'input'): void
  (e: 'fs-open'): void
  (e: 'fs-close', kept: boolean): void
}>()

const root = ref<HTMLDivElement | null>(null)
const editor = ref<HTMLDivElement | null>(null)
const imgInput = ref<HTMLInputElement | null>(null)

const isFs = ref(false)
const headOpen = ref(false)
const headTag = ref('P')
const fsCount = ref(0)
const uploading = ref(false)

let savedRange: Range | null = null
let fsSnap: { html: string; scroll: number } | null = null
let bodyOverflow = ''

const headLabel = computed(() => (headTag.value === 'P' ? '标题' : headTag.value))

function syncCount(): void {
  const el = editor.value
  fsCount.value = el ? stripTags(sanitizeRich(el.innerHTML)).replace(/\s+/g, '').length : 0
}

function emitHtml(): void {
  const el = editor.value
  if (!el) return
  emit('update:html', el.innerHTML)
  emit('input')
  syncCount()
}

/* 选区只能在这里追：工具栏点击后 selectionchange 会先落到按钮上 */
function onSelectionChange(): void {
  const el = editor.value
  if (!el) return
  const sel = document.getSelection()
  if (sel && sel.rangeCount && el.contains(sel.anchorNode)) {
    savedRange = sel.getRangeAt(0).cloneRange()
    let v = ''
    try {
      v = String(document.queryCommandValue('formatBlock') || '').toLowerCase()
    } catch {
      v = ''
    }
    v = v.replace(/[<>/]/g, '')
    const m = /^h([1-5])$/.exec(v)
    headTag.value = m ? 'H' + m[1] : 'P'
  }
}

function restoreRange(): boolean {
  const el = editor.value
  if (!el) return false
  el.focus()
  const sel = document.getSelection()
  if (savedRange && el.contains(savedRange.startContainer)) {
    sel?.removeAllRanges()
    sel?.addRange(savedRange)
    return true
  }
  return false
}

function insertHtml(html: string): void {
  const el = editor.value
  if (!restoreRange() && el) {
    // 从没在编辑区落过光标：插到末尾，而不是文档开头
    el.focus()
    const r = document.createRange()
    r.selectNodeContents(el)
    r.collapse(false)
    const sel = document.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(r)
  }
  document.execCommand('insertHTML', false, html)
  emitHtml()
}

function cmd(name: string, val?: string): void {
  restoreRange()
  // 不传值时给空串：execCommand 的 value 参数在类型上是 string，传 null 会被 TS 挡下
  document.execCommand(name, false, val ?? '')
  emitHtml()
}
function selectedText(): string {
  const sel = document.getSelection()
  return sel && sel.rangeCount ? String(sel.getRangeAt(0).toString()) : ''
}

function onAction(act: string): void {
  if (act === 'bold') return cmd('bold')
  if (act === 'list') return cmd('insertUnorderedList')
  if (act === 'head') {
    headOpen.value = true
    return
  }
  if (act === 'code') {
    const text = selectedText()
    if (!text) return void toast('先选中要变代码的文字')
    return insertHtml('<code>' + text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</code>')
  }
  if (act === 'link') {
    const text = selectedText()
    if (!text) return void toast('先选中要加链接的文字')
    const url = window.prompt('输入链接地址（http/https）', 'https://')
    if (!url) return
    if (!/^https?:\/\//i.test(url.trim())) return void toast('只支持 http/https 链接')
    const safe = url.trim().replace(/"/g, '%22')
    return insertHtml(
      '<a href="' + safe + '" target="_blank" rel="noopener">' + text.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '</a>'
    )
  }
  if (act === 'img') {
    if (!props.uploadImage) return
    imgInput.value?.click()
  }
}

function applyHead(tag: string): void {
  headOpen.value = false
  cmd('formatBlock', tag === 'P' ? 'P' : tag)
  headTag.value = tag
}

async function onImgPick(ev: Event): Promise<void> {
  const input = ev.target as HTMLInputElement
  const file = (input.files || [])[0]
  input.value = ''
  if (!file || !props.uploadImage || uploading.value) return
  uploading.value = true
  try {
    const url = await props.uploadImage(file)
    if (url) {
      insertHtml('<img src="' + url.replace(/"/g, '%22') + '" alt="描述图片">')
      toast('图片已插入')
    }
  } catch (e) {
    const msg = (e as Error).message
    if (msg !== 'AUTH_EXPIRED') toast(msg || '图片上传失败')
  } finally {
    uploading.value = false
  }
}

function openFs(): void {
  const el = editor.value
  if (!el || isFs.value) return
  fsSnap = { html: el.innerHTML, scroll: el.scrollTop }
  bodyOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  isFs.value = true
  emit('fs-open')
  nextTick(() => {
    if (!fsSnap) return
    el.scrollTop = fsSnap.scroll
    restoreRange()
    syncCount()
  })
}

function closeFs(keep: boolean): void {
  const el = editor.value
  const snap = fsSnap
  isFs.value = false
  if (el && snap) {
    if (!keep) {
      // 取消：回到打开全屏前的内容，别把半成品写回表单
      el.innerHTML = snap.html
      savedRange = null
      emit('update:html', snap.html)
      syncCount()
    }
    el.scrollTop = snap.scroll
  }
  document.body.style.overflow = bodyOverflow
  fsSnap = null
  emit('fs-close', keep)
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key !== 'Escape') return
  if (isFs.value) {
    e.preventDefault()
    closeFs(false)
    return
  }
  if (headOpen.value) {
    e.preventDefault()
    headOpen.value = false
  }
}

function writeInitial(): void {
  const el = editor.value
  if (!el) return
  el.innerHTML = sanitizeRich(props.initialHtml)
  syncCount()
}

onMounted(() => {
  writeInitial()
  document.addEventListener('selectionchange', onSelectionChange)
  document.addEventListener('keydown', onKeydown)
})

onBeforeUnmount(() => {
  document.removeEventListener('selectionchange', onSelectionChange)
  document.removeEventListener('keydown', onKeydown)
  if (isFs.value) document.body.style.overflow = bodyOverflow
})

/* 父组件换记录（resetToken 变）才重写内容；普通输入不回写，否则光标会被搬到开头 */
watch(
  () => props.resetToken,
  () => writeInitial()
)
</script>

<template>
  <div ref="root" class="mrt" :class="{ 'is-fs': isFs }">
    <div class="mrt-fs-head">
      <button type="button" @click="closeFs(false)">取消</button>
      <span>编辑 Bug 描述</span>
      <button type="button" class="ok" @click="closeFs(true)">完成</button>
    </div>
    <div class="mrt-bar" @mousedown.prevent>
      <button type="button" class="b" aria-label="加粗" @click="onAction('bold')">B</button>
      <button type="button" :aria-label="headTag === 'P' ? '段落样式，当前正文' : '段落样式，当前' + headTag" @click="onAction('head')">
        {{ headLabel }}
      </button>
      <button type="button" aria-label="行内代码" @click="onAction('code')">&lt;/&gt;</button>
      <button type="button" aria-label="列表" @click="onAction('list')">≡</button>
      <button type="button" aria-label="插入链接" @click="onAction('link')">链</button>
      <button type="button" aria-label="插入图片" @click="onAction('img')">图</button>
      <button class="mrt-fs-btn" type="button" aria-label="全屏编辑描述" @click="openFs">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
        </svg>
      </button>
    </div>
    <div ref="editor" class="mrt-body" contenteditable="true" data-ph="描述现象、复现步骤与期望结果" @input="emitHtml"></div>
    <div class="mrt-fs-foot">
      <span>描述随表单保存，完成后别忘点底部「保存」</span>
      <span id="bfFsCount">{{ fsCount }} 字</span>
    </div>

    <!-- 段落样式：PC 是 正文/H1–H5 下拉，手机沿用底部抽屉 -->
    <div v-if="headOpen" class="ws-sheet-mask" role="dialog" aria-modal="true" @click.self="headOpen = false">
      <div class="ws-sheet">
        <h4>段落样式</h4>
        <div class="ws-sheet-list">
          <button type="button" :class="{ on: headTag === 'P' }" @click="applyHead('P')">正文<em>普通段落</em></button>
          <button type="button" :class="{ on: headTag === 'H1' }" @click="applyHead('H1')">H1<em>一级标题</em></button>
          <button type="button" :class="{ on: headTag === 'H2' }" @click="applyHead('H2')">H2<em>二级标题</em></button>
          <button type="button" :class="{ on: headTag === 'H3' }" @click="applyHead('H3')">H3<em>三级标题</em></button>
          <button type="button" :class="{ on: headTag === 'H4' }" @click="applyHead('H4')">H4<em>四级标题</em></button>
          <button type="button" :class="{ on: headTag === 'H5' }" @click="applyHead('H5')">H5<em>五级标题</em></button>
        </div>
      </div>
    </div>

    <input ref="imgInput" type="file" accept="image/*" hidden @change="onImgPick">
  </div>
</template>
