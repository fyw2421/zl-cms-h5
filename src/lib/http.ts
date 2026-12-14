import { authState, isIdleExpired, purgeAuth, tokenExpired, touchSeen } from './auth'
import { toast } from './toast'

/* 请求口径与 PC 端一致：https://cms.zhongliukongjian.com:9032/api
   超时对齐 PC 端 axios 的 60000ms 里偏紧的一档——移动网络半挂死时 fetch 可能挂几分钟，
   不设上限会让 busy 锁和「提交中…」一直挂着，用户除了刷新没有别的办法 */
export const API_BASE = 'https://cms.zhongliukongjian.com:9032/api'

/** 单次请求上限（毫秒）：对齐 PC 端 axios 的 60000 里偏紧的一档，移动网络半挂死时不至于无限等 */
export const API_TIMEOUT_MS = 15000

export type NetKind = 'timeout' | 'http5xx' | 'offline' | 'unreachable'

export class ApiError extends Error {
  kind?: NetKind
  code?: number
  constructor(msg: string, kind?: NetKind, code?: number) {
    super(msg)
    this.name = 'ApiError'
    this.kind = kind
    this.code = code
  }
}

const NET_MSGS: Record<NetKind, string> = {
  timeout: '服务器响应超时，可能正在维护或网络很慢；仅显示本机缓存，仅供查看，内容可能不是最新，请稍后重试。',
  http5xx: '服务器暂时故障，仅显示本机缓存，仅供查看，内容可能不是最新，请稍后重试。',
  offline: '手机当前未联网，仅显示本机缓存，仅供查看，内容可能不是最新，请检查网络后刷新。',
  unreachable: '无法连接到服务器（服务未启动或网络异常），仅显示本机缓存，仅供查看，内容可能不是最新。'
}

/* 写请求不带「仅显示本机缓存」：保存/删除没有缓存可看，
   而且这句话会让人以为改动已经落库，与「没保存成功」正好相反。 */
const NET_MSGS_WRITE: Record<NetKind, string> = {
  timeout: '服务器响应超时，可能正在维护或网络很慢；这次操作没有完成，请确认网络后重试。',
  http5xx: '服务器暂时故障；这次操作没有完成，请稍后重试。',
  offline: '手机当前未联网；这次操作没有完成，请联网后重试。',
  unreachable: '无法连接到服务器（服务未启动或网络异常）；这次操作没有完成，请稍后重试。'
}

export function netError(kind: NetKind, msg?: string): ApiError {
  return new ApiError(msg || NET_MSGS[kind], kind)
}

export function isNetworkError(e: unknown): boolean {
  return !!(e && (e as ApiError).kind)
}

/** 登录过期后的收尾：清凭证、提示、跳到登录页。由 main.ts 注册导航动作，避免 http ↔ router 循环依赖 */
let onExpired: (() => void) | null = null
export function setExpiredHandler(fn: () => void): void {
  onExpired = fn
}

export function handleExpired(msg?: string): void {
  authState.auth = null
  purgeAuth()
  if (msg) toast(msg)
  if (onExpired) onExpired()
}

export interface ApiResult<T> {
  code: number
  msg?: string
  data?: T
  /** 分页接口的数量字段（列表壳的「共 N 条」与「加载更多」按它判） */
  count?: number
}

export interface ApiOptions {
  params?: Record<string, string | number | boolean | undefined | null>
  body?: unknown
  timeoutMs?: number
}

export async function api<T = unknown>(
  method: 'get' | 'post' | 'put' | 'delete',
  path: string,
  opts: ApiOptions = {}
): Promise<ApiResult<T>> {
  /* 读请求失败可以「回退到本机缓存」，写请求不能——文案要分开，见 NET_MSGS_WRITE */
  const write = method !== 'get'
  let url = API_BASE + path
  const pairs: string[] = []
  if (opts.params) {
    Object.keys(opts.params).forEach((k) => {
      const v = opts.params![k]
      if (v === undefined || v === null || v === '') return
      pairs.push(encodeURIComponent(k) + '=' + encodeURIComponent(String(v)))
    })
  }
  // get 走 _t 破缓存：iOS 微信会拿磁盘缓存顶掉新数据
  if (method === 'get') pairs.push('_t=' + Date.now())
  if (pairs.length) url += '?' + pairs.join('&')

  const headers: Record<string, string> = { 'Content-Type': 'application/json;charset=UTF-8' }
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
    touchSeen()
  }

  // 超时上限：AbortController 可用时中止请求；不可用（旧版 iOS Safari）时仍用
  // Promise.race 兜底 reject，否则定时器没人消费、请求永远 pending
  let timedOut = false
  let timeoutReject: ((e: unknown) => void) | null = null
  const timeoutPromise = new Promise<never>((_, reject) => {
    timeoutReject = reject
  })
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null
  const timer = window.setTimeout(() => {
    timedOut = true
    if (ctrl) ctrl.abort()
    if (timeoutReject) timeoutReject(netError('timeout'))
  }, opts.timeoutMs || API_TIMEOUT_MS)

  let resp: Response
  try {
    resp = await Promise.race([
      fetch(url, {
        method: method.toUpperCase(),
        headers,
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined
      }),
      timeoutPromise
    ])
  } catch {
    window.clearTimeout(timer)
    if (timedOut) throw netError('timeout', write ? NET_MSGS_WRITE.timeout : undefined)
    // fetch 抛错时底层原因浏览器不暴露：设备明确离线判 offline，其余（服务没开/DNS/CORS）归 unreachable
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false
    const kind: NetKind = offline ? 'offline' : 'unreachable'
    throw write ? netError(kind, NET_MSGS_WRITE[kind]) : netError(kind)
  }

  // 5xx 在解析 body 之前拦下：502 时网关多半返回 HTML，等 json() 失败再判会误报成「无法解析」
  if (resp.status >= 500) {
    window.clearTimeout(timer)
    throw write
      ? netError('http5xx', '服务器暂时故障（HTTP ' + resp.status + '）；这次操作没有完成，请稍后重试。')
      : netError(
          'http5xx',
          '服务器暂时故障（HTTP ' + resp.status + '），仅显示本机缓存，仅供查看，内容可能不是最新，请稍后重试。'
        )
  }

  let data: ApiResult<T> | null = null
  try {
    data = (await Promise.race([resp.json(), timeoutPromise])) as ApiResult<T>
  } catch {
    throw timedOut ? netError('timeout') : new ApiError('接口返回无法解析（HTTP ' + resp.status + '）')
  } finally {
    window.clearTimeout(timer)
  }

  if (resp.status === 401 || (data && data.code === -2)) {
    handleExpired((data && data.msg) || '登录已过期，请重新登录')
    throw new ApiError('AUTH_EXPIRED', undefined, -2)
  }
  if (resp.status === 403 || (data && data.code === -3)) {
    throw new ApiError((data && data.msg) || '无权限访问', undefined, -3)
  }
  return data as ApiResult<T>
}
