import { reactive } from 'vue'

/* 全局轻提示：与旧实现同一条 toast 元素（.toast / .center），2.6 秒自动收起。
   同时只允许一条在屏，后来的直接顶掉前一条——排队会让「保存中…」这类瞬时提示滞留。 */
export const toastState = reactive({
  msg: '',
  center: false,
  show: false
})

let timer: number | null = null

export function toast(msg: string, center = false): void {
  toastState.msg = msg
  toastState.center = !!center
  toastState.show = true
  if (timer) window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    toastState.show = false
  }, 2600)
}
