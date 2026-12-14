<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { saveBlob } from '../lib/blob'
import { toast } from '../lib/toast'

/* 报表灯箱：服务端 base64 PNG 的全屏预览。
   手势口径照旧实现：双指缩放、单指拖动、双击在 fit 与 fit×2.5 之间切换、
   桌面滚轮以光标为锚、方向键平移；点空白关闭，返回键与 ✕ 行为一致（history 同步）。 */

const props = defineProps<{
  open: boolean
  src: string
  title: string
  /** 保存时用的文件名（含扩展名） */
  filename: string
}>()

const emit = defineEmits<{ (e: 'close'): void }>()

const stage = ref<HTMLDivElement | null>(null)
const imgEl = ref<HTMLImageElement | null>(null)
const scale = ref(1)
const tx = ref(0)
const ty = ref(0)

let iw = 0
let ih = 0
let vw = 0
let vh = 0
let fit = 1
let minS = 0.5
let maxS = 6
let wide = false
let pushed = false
let lastTap = 0

type TouchState =
  | { mode: 'pinch'; d: number; s: number; cx: number; cy: number; tx: number; ty: number }
  | { mode: 'pan'; x: number; y: number; tx: number; ty: number; sx: number; sy: number; t: number; moved: boolean }
let touch: TouchState | null = null

const transform = computed(
  () => 'translate(' + tx.value + 'px,' + ty.value + 'px) scale(' + scale.value + ')'
)

function clampTransform(): void {
  const w = iw * scale.value
  const h = ih * scale.value
  const pad = 24
  if (w <= vw) tx.value = (vw - w) / 2
  else tx.value = Math.min(pad, Math.max(vw - w - pad, tx.value))
  if (h <= vh) ty.value = (vh - h) / 2
  else ty.value = Math.min(pad, Math.max(vh - h - pad, ty.value))
}

function apply(): void {
  clampTransform()
}

function layout(): void {
  const stageEl = stage.value
  const img = imgEl.value
  if (!stageEl || !img) return
  vw = stageEl.clientWidth || window.innerWidth
  vh = stageEl.clientHeight || window.innerHeight
  iw = img.naturalWidth || 1
  ih = img.naturalHeight || 1
  img.style.width = iw + 'px'
  img.style.height = ih + 'px'
  wide = iw / ih > 2
  fit = wide ? 1 : Math.min(1, (vw - 16) / iw, (vh - 16) / ih)
  minS = wide ? Math.min(1, (vw - 16) / iw) : 0.5
  maxS = wide ? 3 : 6
  scale.value = fit
  tx.value = wide ? 8 : (vw - iw * fit) / 2
  ty.value = (vh - ih * fit) / 2
  apply()
}

function localPt(t: { clientX: number; clientY: number }): { x: number; y: number } {
  const r = stage.value ? stage.value.getBoundingClientRect() : { left: 0, top: 0 }
  return { x: t.clientX - r.left, y: t.clientY - r.top }
}

function dist(a: { clientX: number; clientY: number }, b: { clientX: number; clientY: number }): number {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
}

function zoomAt(px: number, py: number, ns: number): void {
  ns = Math.min(maxS, Math.max(minS, ns))
  const ax = (px - tx.value) / scale.value
  const ay = (py - ty.value) / scale.value
  scale.value = ns
  tx.value = px - ax * ns
  ty.value = py - ay * ns
  apply()
}

function onTouchStart(e: TouchEvent): void {
  if (e.touches.length === 2) {
    const p1 = localPt(e.touches[0])
    const p2 = localPt(e.touches[1])
    touch = {
      mode: 'pinch',
      d: dist(e.touches[0], e.touches[1]),
      s: scale.value,
      cx: (p1.x + p2.x) / 2,
      cy: (p1.y + p2.y) / 2,
      tx: tx.value,
      ty: ty.value
    }
    if (e.cancelable) e.preventDefault()
  } else if (e.touches.length === 1) {
    const p = localPt(e.touches[0])
    touch = {
      mode: 'pan',
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      tx: tx.value,
      ty: ty.value,
      sx: p.x,
      sy: p.y,
      t: Date.now(),
      moved: false
    }
  }
}

function onTouchMove(e: TouchEvent): void {
  if (!touch) return
  if (touch.mode === 'pinch' && e.touches.length === 2) {
    if (e.cancelable) e.preventDefault()
    const k = dist(e.touches[0], e.touches[1]) / (touch.d || 1)
    const ns = Math.min(maxS, Math.max(minS, touch.s * k))
    const ax = (touch.cx - touch.tx) / touch.s
    const ay = (touch.cy - touch.ty) / touch.s
    scale.value = ns
    tx.value = touch.cx - ax * ns
    ty.value = touch.cy - ay * ns
    apply()
  } else if (touch.mode === 'pan' && e.touches.length === 1) {
    const dx = e.touches[0].clientX - touch.x
    const dy = e.touches[0].clientY - touch.y
    if (Math.abs(dx) > 6 || Math.abs(dy) > 6) touch.moved = true
    if (scale.value * iw > vw || scale.value * ih > vh) {
      if (e.cancelable) e.preventDefault()
      tx.value = touch.tx + dx
      ty.value = touch.ty + dy
      apply()
    }
  }
}

function onTouchEnd(e: TouchEvent): void {
  if (!touch) return
  // 单击 300ms 内再点 = 双击：在 fit 与 fit×2.5 之间切换，以点击点为锚
  if (touch.mode === 'pan' && !touch.moved && Date.now() - touch.t < 300) {
    const now = Date.now()
    if (now - lastTap < 320) {
      const target = Math.abs(scale.value - fit) < 0.01 ? Math.min(fit * 2.5, maxS) : fit
      zoomAt(touch.sx, touch.sy, target)
      lastTap = 0
    } else {
      lastTap = now
    }
  }
  if (e.touches.length === 0) touch = null
}

function onWheel(e: WheelEvent): void {
  if (!props.open) return
  e.preventDefault()
  const p = localPt(e)
  zoomAt(p.x, p.y, scale.value * (e.deltaY < 0 ? 1.12 : 1 / 1.12))
}

function onDblclick(e: MouseEvent): void {
  const p = localPt(e)
  zoomAt(p.x, p.y, Math.abs(scale.value - fit) < 0.01 ? Math.min(fit * 2.5, maxS) : fit)
}

function onStageClick(e: MouseEvent): void {
  // 点空白处关闭；点图片本身不关，避免拖动结束误触
  if (e.target === stage.value) doClose()
}

function onKey(e: KeyboardEvent): void {
  if (!props.open) return
  const step = 60
  if (e.key === 'Escape') {
    e.preventDefault()
    doClose()
  } else if (e.key === 'ArrowLeft') {
    tx.value += step
    apply()
    e.preventDefault()
  } else if (e.key === 'ArrowRight') {
    tx.value -= step
    apply()
    e.preventDefault()
  } else if (e.key === 'ArrowUp') {
    ty.value += step
    apply()
    e.preventDefault()
  } else if (e.key === 'ArrowDown') {
    ty.value -= step
    apply()
    e.preventDefault()
  }
}

function onPop(): void {
  if (!props.open) return
  pushed = false
  emit('close')
}

function onResize(): void {
  if (props.open) layout()
}

function doClose(): void {
  if (!props.open) return
  if (pushed) {
    // 与返回键行为一致：UI 与历史同步，popstate 里再真正关闭
    history.back()
    return
  }
  emit('close')
}

function onImgLoad(): void {
  layout()
}

async function saveImage(): Promise<void> {
  const src = props.src
  if (!src) {
    toast('图片数据异常，无法保存')
    return
  }
  /* 报表图已从 data: 改成 blob:（省内存），保存要跟着换一条路：
     blob 直接读回来存，别再按 base64 正则解析 */
  if (src.indexOf('blob:') === 0) {
    try {
      const resp = await fetch(src)
      saveBlob(await resp.blob(), props.filename)
    } catch {
      /* 父组件换月份时会把旧 blob revoke 掉，这时 fetch 必失败：
         别只说「保存失败」，否则用户以为是浏览器问题 */
      toast('图片已更新，请关闭预览、重新查询后再保存')
    }
    return
  }
  const m = src.match(/^data:image\/([a-z0-9+.-]+);base64,(.+)$/i)
  if (!m) {
    toast('图片数据异常，无法保存')
    return
  }
  const bin = atob(m[2])
  const u8 = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i)
  saveBlob(new Blob([u8], { type: 'image/' + m[1] }), props.filename)
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      touch = null
      lastTap = 0
      pushed = true
      history.pushState({ reportLb: 1 }, '', location.hash)
      window.addEventListener('popstate', onPop)
      window.addEventListener('resize', onResize)
      window.addEventListener('keydown', onKey)
      nextTick(() => {
        // data URL 可能已解码完成，onload 不补发，所以主动布局一次
        layout()
      })
    } else {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('resize', onResize)
      window.removeEventListener('keydown', onKey)
      pushed = false
    }
  }
)

onBeforeUnmount(() => {
  window.removeEventListener('popstate', onPop)
  window.removeEventListener('resize', onResize)
  window.removeEventListener('keydown', onKey)
})
</script>

<template>
  <div v-if="props.open" class="report-lb" role="dialog" aria-modal="true" aria-label="月度报表放大预览">
    <div class="report-lb-bar">
      <span class="rl-title">{{ props.title || '月度报表' }}</span>
      <button type="button" @click="saveImage">保存图片</button>
      <button type="button" aria-label="关闭放大预览" @click="doClose">✕</button>
    </div>
    <div
      ref="stage"
      class="report-lb-stage"
      @touchstart="onTouchStart"
      @touchmove="onTouchMove"
      @touchend="onTouchEnd"
      @wheel="onWheel"
      @dblclick="onDblclick"
      @click="onStageClick"
    >
      <img ref="imgEl" :src="props.src" :style="{ transform }" alt="月度报表放大预览" @load="onImgLoad" />
    </div>
    <div class="report-lb-hint">双指缩放 / 双击放大，拖动查看；返回键或 ✕ 关闭</div>
  </div>
</template>
