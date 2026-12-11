<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { drawLogShot, shotFileName } from '../features/logShot'
import type { LogRow } from '../features/log'
import { toast } from '../lib/toast'

/* 部门日志截图预览：canvas 画 1130 宽的长表 → 弹窗内预览 → 点图/「预览」进灯箱放大。
   左钮按环境给「转发 / 复制截图 / 隐藏」，右钮恒为下载：
   - 移动端只给「转发」（真支持文件分享时）或隐藏，绝不给「复制截图」——微信移动端聊天框不收粘贴图片；
   - 桌面端安全上下文才给「复制截图」；
   - 夸克/UC/QQ 浏览器把 navigator.share 做成空壳（canShare 报 true 却不弹面板、promise 不 settle），
     直接按不支持处理，另加 2.5 秒兜底提示。
   关闭即释放画布位图（常态 5–7MB，截断到 8000px 时可达 36MB），重开时重画。 */

const props = defineProps<{
  open: boolean
  rows: LogRow[]
  deptName: string
  date: string
}>()

const emit = defineEmits<{ (e: 'close'): void }>()

const canvas = ref<HTMLCanvasElement | null>(null)
const previewBox = ref<HTMLDivElement | null>(null)
const copyMode = ref<'' | 'forward' | 'copy'>('')
const tipVisible = ref(false)

/* 同一份 PNG 在转发 / 复制 / 下载 / 灯箱之间复用，避免 1130×N 大图反复编码 */
let blobCache: Blob | null = null
let objectUrl = ''

function invalidateBlob(): void {
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl)
    objectUrl = ''
  }
  blobCache = null
}

function withBlob(cb: (blob: Blob | null) => void): void {
  if (blobCache) {
    cb(blobCache)
    return
  }
  const c = canvas.value
  if (!c) {
    cb(null)
    return
  }
  const gen = drawGen
  c.toBlob((blob) => {
    // 编码在飞时预览被关掉（画布已置 0×0），晚到的结果不许进缓存
    if (gen !== drawGen) return
    if (blob && c.width > 0 && c.height > 0) blobCache = blob
    cb(blob)
  }, 'image/png')
}

function isMobileBrowser(): boolean {
  return /Android|iPhone|iPad|iPod|HarmonyOS|OpenHarmony|Mobile/i.test(navigator.userAgent || '')
}

function isShareLikelyStub(): boolean {
  return /Quark|UCBrowser|UCWEB|MQQBrowser/i.test(navigator.userAgent || '')
}


/* 左钮按环境配置：支持文件分享→「转发」；否则桌面 https 剪贴板→「复制截图」；都不支持就隐藏 */
function configureCopyBtn(): void {
  copyMode.value = ''
  // 非安全上下文：share 与 clipboard 都被浏览器禁用，直接隐藏，且不预热 Blob
  if (!window.isSecureContext) return
  const canCopy =
    !isMobileBrowser() &&
    !!navigator.clipboard &&
    typeof navigator.clipboard.write === 'function' &&
    typeof ClipboardItem !== 'undefined'
  withBlob((blob) => {
    if (!blob) return
    try {
      const file = new File([blob], shotFileName(props.date, props.deptName), { type: 'image/png' })
      if (!isShareLikelyStub() && typeof navigator.share === 'function' && navigator.canShare({ files: [file] })) {
        copyMode.value = 'forward'
        return
      }
    } catch {
      /* 旧浏览器无 File 构造，保持复制/隐藏判定 */
    }
    if (canCopy) copyMode.value = 'copy'
  })
}

/* 调 share() 并给「什么都不发生」兜底：2.5 秒仍无结果且页面还在前台就明说走下载 */
function shareWithWatchdog(data: { files: File[]; title: string; text: string }): void {
  let done = false
  let p: Promise<void> | undefined
  try {
    p = navigator.share ? navigator.share!(data) : undefined
  } catch {
    toast('转发失败，请用下载截图')
    return
  }
  if (!p || typeof p.then !== 'function') {
    toast('当前浏览器不支持直接转发，请用下载截图')
    return
  }
  p.then(
    () => {
      done = true
    },
    (err: Error) => {
      done = true
      if (err && err.name === 'AbortError') return // 用户主动取消，静默
      toast('转发失败，请用下载截图')
    }
  )
  window.setTimeout(() => {
    // 面板真的弹出时页面通常已退到后台；仍在前台且一直没结果，就是空壳实现
    if (!done && document.visibilityState === 'visible') toast('没弹出分享面板？请用「下载截图」')
  }, 2500)
}

function forwardShot(): void {
  // share() 必须在用户手势的同步调用栈里执行，缓存未就绪时不能让用户白点
  if (!blobCache) {
    toast('截图生成中，请稍后再试')
    return
  }
  try {
    const file = new File([blobCache], shotFileName(props.date, props.deptName), { type: 'image/png' })
    if (typeof navigator.share === 'function' && navigator.canShare({ files: [file] })) {
      shareWithWatchdog({
        files: [file],
        title: '工作日志截图',
        text: '[' + props.deptName + '][' + props.date + ']工作日志'
      })
      return
    }
  } catch {
    /* 落到提示 */
  }
  toast('当前浏览器不支持直接转发，请用下载截图')
}

function copyShot(): void {
  if (isMobileBrowser()) {
    toast('移动端复制的图片贴不进微信，请用「下载截图」')
    return
  }
  withBlob((blob) => {
    if (!blob) {
      toast('截图生成失败')
      return
    }
    if (
      window.isSecureContext &&
      navigator.clipboard &&
      typeof navigator.clipboard.write === 'function' &&
      typeof ClipboardItem !== 'undefined'
    ) {
      navigator.clipboard
        .write([new ClipboardItem({ 'image/png': blob })])
        .then(() => toast('截图已复制到剪贴板'))
        .catch(() => toast('复制失败，请用下载截图'))
      return
    }
    toast('当前环境无法复制图片，请用下载截图')
  })
}

function onCopyClick(): void {
  if (copyMode.value === 'forward') forwardShot()
  else copyShot()
}

function downloadShot(): void {
  withBlob((blob) => {
    if (!blob) {
      toast('截图生成失败')
      return
    }
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = shotFileName(props.date, props.deptName)
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    const ua = navigator.userAgent || ''
    const isIOS = /iphone|ipad|ipod/i.test(ua)
    // 移动端下载落在「下载」目录，不在相册：微信要按「+」→文件→最近下载发
    toast(
      isIOS
        ? '已打开图片，长按保存到相册'
        : isMobileBrowser()
          ? '已保存到「下载」，微信发送时点「+」→文件→最近下载'
          : '图片已下载'
    )
  })
}

/* ---------- 灯箱 ---------- */

const lbOpen = ref(false)
const lbSrc = ref('')
const lbScale = ref(1)
const lbTx = ref(0)
const lbTy = ref(0)
const lbImg = ref<HTMLImageElement | null>(null)

let lbGen = 0

type Gesture =
  | { mode: 'pinch'; d: number; s: number; cx: number; cy: number; tx: number; ty: number }
  | { mode: 'pan'; x: number; y: number; tx: number; ty: number }
let gesture: Gesture | null = null

function lbApply(): void {
  const el = lbImg.value
  if (el) el.style.transform = 'translate(' + lbTx.value + 'px,' + lbTy.value + 'px) scale(' + lbScale.value + ')'
}

function lbReset(): void {
  lbScale.value = 1
  lbTx.value = 0
  lbTy.value = 0
  lbApply()
}

function dist(a: { clientX: number; clientY: number }, b: { clientX: number; clientY: number }): number {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
}

function openLightbox(): void {
  if (lbOpen.value) return
  lbReset()
  lbOpen.value = true
  const gen = ++lbGen
  // 统一走 Blob(objectURL)：http 下不预热缓存，走 toDataURL 会每次放大都在主线程同步编码
  withBlob((blob) => {
    if (gen !== lbGen || !lbOpen.value) return
    if (!blob) {
      toast('截图生成失败')
      return
    }
    if (objectUrl) URL.revokeObjectURL(objectUrl)
    objectUrl = URL.createObjectURL(blob)
    lbSrc.value = objectUrl
  })
}

function closeLightbox(): void {
  lbReset()
  lbOpen.value = false
  lbSrc.value = ''
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl)
    objectUrl = ''
  }
}

function onLbTouchStart(e: TouchEvent): void {
  if (e.touches.length === 2) {
    gesture = {
      mode: 'pinch',
      d: dist(e.touches[0], e.touches[1]),
      s: lbScale.value,
      cx: (e.touches[0].clientX + e.touches[1].clientX) / 2,
      cy: (e.touches[0].clientY + e.touches[1].clientY) / 2,
      tx: lbTx.value,
      ty: lbTy.value
    }
  } else if (e.touches.length === 1 && lbScale.value > 1) {
    gesture = { mode: 'pan', x: e.touches[0].clientX, y: e.touches[0].clientY, tx: lbTx.value, ty: lbTy.value }
  }
}

function onLbTouchMove(e: TouchEvent): void {
  if (gesture && gesture.mode === 'pinch' && e.touches.length === 2) {
    if (e.cancelable) e.preventDefault()
    const nd = dist(e.touches[0], e.touches[1])
    lbScale.value = Math.min(6, Math.max(1, gesture.s * (nd / gesture.d)))
    lbTx.value = gesture.tx + ((e.touches[0].clientX + e.touches[1].clientX) / 2 - gesture.cx)
    lbTy.value = gesture.ty + ((e.touches[0].clientY + e.touches[1].clientY) / 2 - gesture.cy)
    lbApply()
  } else if (gesture && gesture.mode === 'pan' && e.touches.length === 1 && lbScale.value > 1) {
    if (e.cancelable) e.preventDefault()
    lbTx.value = gesture.tx + (e.touches[0].clientX - gesture.x)
    lbTy.value = gesture.ty + (e.touches[0].clientY - gesture.y)
    lbApply()
  }
}

function onLbTouchEnd(e: TouchEvent): void {
  if (e.touches.length === 0) gesture = null
  else if (e.touches.length === 1) gesture = null
}

/* 桌面鼠标滚轮缩放（1×–6×），回到 1× 时复位平移 */
function onLbWheel(e: WheelEvent): void {
  e.preventDefault()
  lbScale.value = Math.min(6, Math.max(1, lbScale.value * (e.deltaY < 0 ? 1.12 : 1 / 1.12)))
  if (lbScale.value === 1) {
    lbTx.value = 0
    lbTy.value = 0
  }
  lbApply()
}

/* ---------- 打开 / 关闭 ---------- */

let drawGen = 0

function drawAndPrepare(): void {
  const c = canvas.value
  if (!c) return
  drawGen++
  invalidateBlob()
  copyMode.value = ''
  const res = drawLogShot(c, props.rows, props.deptName, props.date)
  if (res.truncated) toast('内容过长，截图已截断')
  configureCopyBtn()
  tipVisible.value = isMobileBrowser()
  // 桌面端焦点给左钮（若已出现）或下载钮；移动端给下载钮，Esc/Tab 都有落点
  window.setTimeout(() => {
    const box = previewBox.value
    const btn = box && box.querySelector<HTMLButtonElement>('.shot-head button:not([hidden])')
    try {
      if (btn) btn.focus({ preventScroll: true })
    } catch {
      /* 忽略 */
    }
  }, 30)
}

function close(): void {
  // 关闭即释放画布位图：常态 5–7MB，截断到 8000px 时可达 36MB，留着没有任何收益
  const c = canvas.value
  if (c && (c.width || c.height)) {
    c.width = 0
    c.height = 0
  }
  invalidateBlob()
  if (lbOpen.value) closeLightbox()
  emit('close')
}

function onKey(e: KeyboardEvent): void {
  if (e.key !== 'Escape') return
  e.preventDefault()
  // 灯箱叠在截图弹窗之上，ESC 先关灯箱
  if (lbOpen.value) closeLightbox()
  else close()
}

watch(
  () => props.open,
  (open) => {
    if (open) {
      window.addEventListener('keydown', onKey)
      void nextTick(drawAndPrepare)
    } else {
      window.removeEventListener('keydown', onKey)
      const c = canvas.value
      if (c && (c.width || c.height)) {
        c.width = 0
        c.height = 0
      }
      invalidateBlob()
      if (lbOpen.value) closeLightbox()
    }
  }
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  invalidateBlob()
})
</script>

<template>
  <div v-if="props.open" class="modal-mask" role="dialog" aria-modal="true" aria-labelledby="shotTitle">
    <div ref="previewBox" class="modal shot-modal">
      <div class="shot-head">
        <button class="shot-preview-head" type="button" @click="openLightbox">预览</button>
        <h3 id="shotTitle">工作日志截图</h3>
        <button class="shot-close" type="button" aria-label="关闭" @click="close">✕</button>
      </div>
      <div class="shot-preview">
        <canvas id="shotCanvas" ref="canvas" tabindex="-1" @click="openLightbox"></canvas>
      </div>
      <div class="modal-btns shot-btns">
        <button v-if="copyMode" class="cancel" type="button" @click="onCopyClick">
          {{ copyMode === 'forward' ? '转发' : '复制截图' }}
        </button>
        <button class="ok" type="button" @click="downloadShot">下载截图</button>
      </div>
      <p v-if="tipVisible" class="shot-tip">预览时，长按图片可尝试分享，不成功请用「下载截图」</p>
    </div>

    <!-- 截图灯箱：点图片全屏放大查看，点遮罩或关闭退出 -->
    <div
      v-if="lbOpen"
      class="shot-lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="工作日志截图放大预览"
      @click.self="closeLightbox"
    >
      <img
        v-if="lbSrc"
        ref="lbImg"
        :src="lbSrc"
        alt="工作日志截图放大预览"
        @touchstart="onLbTouchStart"
        @touchmove="onLbTouchMove"
        @touchend="onLbTouchEnd"
        @touchcancel="onLbTouchEnd"
        @wheel="onLbWheel"
      />
      <button class="lightbox-close" type="button" aria-label="关闭放大预览" @click="closeLightbox">✕</button>
    </div>
  </div>
</template>
