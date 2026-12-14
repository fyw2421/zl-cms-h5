import { API_BASE, ApiError, handleExpired, netError } from './http'
import { authState, isIdleExpired, tokenExpired } from './auth'
import { toast } from './toast'

/* 二进制下载：月度报表 / 工作统计的导出都是 GET 直接回 xlsx。
   不复用 api()：那条路按 JSON 解析，二进制会当场炸，而且导出要 60s 的上限
   （整月整部门的表，PC 端 axios 也是 6e4）。 */

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export async function apiBlob(path: string, params: Record<string, string | number | undefined>): Promise<Blob> {
  const pairs: string[] = []
  Object.keys(params || {}).forEach((k) => {
    const v = params[k]
    if (v === undefined || v === null || v === '') return
    pairs.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)))
  })
  pairs.push('_t=' + Date.now())
  const url = API_BASE + path + '?' + pairs.join('&')

  const headers: Record<string, string> = {}
  const auth = authState.auth
  if (auth && auth.token) {
    // 与 api()/uploadForm() 同口径：过期就别发这次导出，省得等服务端 401
    if (tokenExpired(auth)) {
      handleExpired('登录有效期已过（12 小时），请重新登录')
      throw new ApiError('AUTH_EXPIRED')
    }
    if (isIdleExpired()) {
      handleExpired('登录状态已超过 4 天未使用，请重新登录')
      throw new ApiError('AUTH_EXPIRED')
    }
    headers['Authorization'] = 'Bearer ' + auth.token
  }

  let timedOut = false
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null
  const timer = window.setTimeout(() => {
    timedOut = true
    if (ctrl) ctrl.abort()
  }, 60000)

  let resp: Response
  try {
    resp = await fetch(url, { method: 'GET', headers, cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
  } catch {
    window.clearTimeout(timer)
    if (timedOut) throw netError('timeout')
    throw netError(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'unreachable')
  }

  if (resp.status === 401) {
    window.clearTimeout(timer)
    handleExpired('登录已过期，请重新登录')
    throw new ApiError('AUTH_EXPIRED')
  }
  if (resp.status === 403) {
    window.clearTimeout(timer)
    throw new ApiError('无权限导出该报表')
  }
  if (resp.status >= 500) {
    window.clearTimeout(timer)
    throw netError('http5xx', '服务器暂时故障（HTTP ' + resp.status + '），请稍后重试。')
  }
  if (!resp.ok) {
    window.clearTimeout(timer)
    throw new ApiError('导出失败（HTTP ' + resp.status + '）')
  }

  let buf: ArrayBuffer
  try {
    buf = await resp.arrayBuffer()
  } catch {
    window.clearTimeout(timer)
    throw netError(timedOut ? 'timeout' : 'unreachable')
  }
  window.clearTimeout(timer)

  const u8 = new Uint8Array(buf)
  // xlsx 是 zip：前两字节必须是 PK。服务端业务错误也可能 200 返回 JSON
  if (u8.length >= 2 && u8[0] === 0x50 && u8[1] === 0x4b) return new Blob([buf], { type: XLSX_MIME })

  let text = ''
  try {
    text = new TextDecoder('utf-8').decode(u8)
  } catch {
    text = ''
  }
  let obj: { msg?: string } | null = null
  try {
    obj = JSON.parse(text) as { msg?: string }
  } catch {
    obj = null
  }
  throw new ApiError((obj && obj.msg) || '导出失败：服务端未返回 Excel 文件')
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  window.setTimeout(() => {
    URL.revokeObjectURL(url)
    if (a.parentNode) a.parentNode.removeChild(a)
  }, 4000)
  // iOS Safari 对 <a download> 支持不稳，提示用户去预览页「存储到文件」
  toast(/iPhone|iPad|iPod/.test(navigator.userAgent) ? '若未自动保存，请在预览页右上角存入「文件」' : '已开始下载')
}

/** 移动端优先走系统分享（微信里能「发送给朋友」），不支持再退回下载 */
export function saveBlob(blob: Blob, filename: string): void {
  let file: File | null = null
  try {
    file = new File([blob], filename, { type: blob.type || 'application/octet-stream' })
  } catch {
    file = null
  }
  const mobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)
  const nav = navigator as Navigator & { canShare?: (d: { files?: File[] }) => boolean; share?: (d: { files?: File[]; title?: string }) => Promise<void> }
  if (file && mobile && nav.canShare && nav.share && nav.canShare({ files: [file] })) {
    nav.share({ files: [file], title: filename }).catch(() => downloadBlob(blob, filename))
    return
  }
  downloadBlob(blob, filename)
}
