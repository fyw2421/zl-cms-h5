import { authState, isIdleExpired, tokenExpired } from './auth'
import { API_BASE, ApiError, handleExpired, isNetworkError } from './http'
import { safeUrl } from './html'
import type { ApiResult } from './http'

/* 上传走 multipart，不能复用 api()——那条通道固定发 JSON 且手写 Content-Type，
   给它加分支等于让两种请求互相污染，所以单独一条。口径照旧实现：
   Authorization 头、60 秒上限、401 / code -2 认过期、413/415 单独给话术。 */

export const BUG_ATT_LIMIT = 10
export const BUG_ATT_MAX = 50 * 1024 * 1024
export const BUG_IMG_MAX = 10 * 1024 * 1024

/* 可执行与脚本类一律拒收：附件会被别的同事下载，不该做脚本的分发通道 */
const BAD_MIME = [
  'application/x-msdownload',
  'application/x-ms-installer',
  'application/x-dosexec',
  'application/x-sh',
  'application/x-shellscript',
  'application/x-bat',
  'application/x-cmd',
  'application/x-msdos-program',
  'application/x-executable',
  'application/x-mach-binary',
  'application/x-httpd-php',
  'application/x-asp',
  'application/x-aspx',
  'application/x-jsp',
  'application/javascript',
  'application/x-javascript',
  'application/x-python',
  'application/x-ruby',
  'application/x-perl',
  'application/x-lua',
  'text/x-php',
  'text/x-python',
  'text/x-shellscript',
  'application/x-ms-shortcut',
  'application/x-ms-registry',
  'application/x-dll',
  'application/x-so',
  'application/java-archive'
]

export interface AttachItem {
  id?: number | string
  name: string
  size: number
  mime: string
  url: string
}

export async function uploadForm<T = unknown>(path: string, file: File, timeoutMs = 60000): Promise<ApiResult<T>> {
  const headers: Record<string, string> = {}
  const auth = authState.auth
  if (auth && auth.token) {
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
  const fd = new FormData()
  fd.append('file', file, file.name || 'file')

  const ctrl = typeof AbortController === 'function' ? new AbortController() : null
  let timedOut = false
  let timeoutReject: ((e: unknown) => void) | null = null
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutReject = reject
  })
  const timeoutErr = (): ApiError => new ApiError('上传超时，请检查网络后重试', 'timeout')
  /* 定时器要撑到 body 解析完：头回来就撤的话，响应体卡住会让 json() 永远不 settle，
     BugFormView 的 uploading 锁就再也放不开，加附件按钮从此点不动。 */
  const timer = window.setTimeout(() => {
    timedOut = true
    if (ctrl) ctrl.abort()
    if (timeoutReject) timeoutReject(timeoutErr())
  }, timeoutMs)

  let resp: Response
  try {
    resp = await Promise.race([
      fetch(API_BASE + path, {
        method: 'POST',
        headers,
        body: fd,
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined
      }),
      timeoutPromise
    ])
  } catch {
    window.clearTimeout(timer)
    if (timedOut) throw timeoutErr()
    throw new ApiError(navigator.onLine === false ? '手机当前未联网，请联网后重试' : '无法连接服务器，请稍后重试', navigator.onLine === false ? 'offline' : 'unreachable')
  }

  let data: ApiResult<T> | null = null
  try {
    data = (await Promise.race([resp.json(), timeoutPromise])) as ApiResult<T>
  } catch {
    if (timedOut) throw timeoutErr()
    throw new Error('上传返回无法解析（HTTP ' + resp.status + '）')
  } finally {
    window.clearTimeout(timer)
  }
  if (resp.status === 401 || (data && data.code === -2)) {
    handleExpired((data && data.msg) || '登录已过期，请重新登录')
    throw new ApiError('AUTH_EXPIRED')
  }
  if (resp.status === 413) throw new Error('文件太大')
  if (resp.status === 415) throw new Error('不支持的文件类型')
  if (!data || data.code !== 0) {
    throw new Error((data && data.msg) || '上传失败（HTTP ' + resp.status + '）')
  }
  return data
}

export function isUploadError(e: unknown): boolean {
  return isNetworkError(e)
}

/** 描述里的插图：只收图片，10MB 上限，返回可直接放进 src 的绝对地址 */
export async function uploadDescriptionImage(file: File): Promise<string> {
  if (file.size > BUG_IMG_MAX) throw new Error('图片不能超过 10MB')
  const d = await uploadForm<Record<string, unknown> | Record<string, unknown>[]>('/Attachments/image', file, 60000)
  const item = Array.isArray(d.data) ? d.data[0] : d.data
  const u = item ? safeUrl(item.url || item.fileUrl || item.path || '') : ''
  if (!u) throw new Error('图片上传返回为空')
  return u
}

/** 表单附件：50MB 上限、拒脚本类、最多 10 个（条数由调用方先判） */
export async function uploadAttachment(file: File, objectId?: string): Promise<AttachItem> {
  if (file.size > BUG_ATT_MAX) throw new Error('单个文件不能超过 50MB')
  if (BAD_MIME.indexOf(file.type) >= 0) throw new Error('不支持的文件类型')
  const qs = '?entityType=Bug' + (objectId ? '&objectId=' + encodeURIComponent(objectId) : '')
  const d = await uploadForm<Record<string, unknown> | Record<string, unknown>[]>('/Attachments/file' + qs, file, 60000)
  const item = Array.isArray(d.data) ? d.data[0] : d.data
  if (!item) throw new Error('附件上传返回为空')
  return {
    id: item.id as number | string | undefined,
    name: String(item.fileName || item.name || file.name),
    size: Number(item.fileSize || file.size || 0),
    mime: String(item.contentType || file.type || ''),
    url: safeUrl(item.url || item.fileUrl || item.path || item.downloadUrl || '')
  }
}

/** 404h → 人话；列表与表单用同一套，避免「0 B」「undefined」露到界面上 */
export function fileSize(n: number): string {
  const v = Number(n) || 0
  if (!v) return ''
  if (v < 1024) return v + ' B'
  if (v < 1024 * 1024) return Math.round(v / 1024) + ' KB'
  return Math.round(v / 1024 / 102.4) / 10 + ' MB'
}
