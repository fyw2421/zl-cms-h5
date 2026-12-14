import { reactive } from 'vue'
import { safeDel, safeGet, safeSet } from './storage'
import { toast } from './toast'
import { resetListCaches } from '../features/listCache'
import { BUG_DRAFT_KEY } from '../features/bugDraft'

/* 登录态：有效期以服务端 JWT 的 exp 为准（实测 12 小时），
   本地「闲置 4 天」只是理论上限，先到的是服务端。 */

export const STORE_AUTH = 'lw_h5_auth_v1'
export const STORE_LAST_SEEN = 'lw_h5_last_seen_v1'
export const STORE_VIEW = 'lw_h5_view_v1'
/* 上次登录用的账号（不是密码）：只为了下次少打一遍账号，登出也保留 */
export const STORE_LAST_USER = 'lw_h5_last_user_v1'
/* Bug 草稿键只在 features/bugDraft.ts 定义一处：登出要按同一个键整份清掉，两处各写一份字符串迟早对不上 */
export { BUG_DRAFT_KEY }

/** 闲置兜底（仅理论上限）：服务端 JWT 实测 12 小时即过期，先于此处生效 */
const IDLE_LIMIT_MS = 4 * 24 * 60 * 60 * 1000

export interface Auth {
  token: string
  /** 毫秒时间戳；0 表示解不出 exp，退化交给 401 被动判定 */
  expiresAt: number
  userId: string
  deptId: string
  deptName?: string
  realName: string
  role: string
}

export const authState = reactive<{
  auth: Auth | null
  /** 启动时因凭证过期被清掉的原因：token（exp 到点）| idle（闲置上限） */
  expiredReason: '' | 'token' | 'idle'
}>({
  auth: null,
  expiredReason: ''
})

/* 解 JWT 的 exp（毫秒）。解析失败返回 0：非 JWT、格式异常或环境不支持 TextDecoder
   都按「不知道有效期」处理，退化为等 401 被动发现，不误伤可用凭证 */
export function jwtExpMs(token: string): number {
  try {
    const seg = String(token || '').split('.')[1]
    if (!seg) return 0
    let b = seg.replace(/-/g, '+').replace(/_/g, '/')
    while (b.length % 4) b += '='
    const bin = atob(b)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const obj = JSON.parse(new TextDecoder('utf-8').decode(bytes)) as { exp?: number }
    const exp = Number(obj && obj.exp)
    return exp > 0 ? exp * 1000 : 0
  } catch {
    return 0
  }
}

export function tokenExpired(a: Auth | null): boolean {
  const at = Number(a && a.expiresAt) || 0
  return at > 0 && Date.now() >= at
}

function lastSeenAt(): number {
  const v = Number(safeGet(STORE_LAST_SEEN))
  return isFinite(v) && v > 0 ? v : 0
}

let lastSeenWriteTs = 0

/* 记录一次「使用」；5 分钟内只写一次，减少存储写入 */
export function touchSeen(force = false): void {
  const now = Date.now()
  if (!force && now - lastSeenWriteTs < 5 * 60 * 1000) return
  lastSeenWriteTs = now
  safeSet(STORE_LAST_SEEN, String(now))
}

export function isIdleExpired(): boolean {
  const t = lastSeenAt()
  return t > 0 && Date.now() - t > IDLE_LIMIT_MS
}

export function purgeAuth(): void {
  safeDel(STORE_AUTH)
  safeDel(STORE_LAST_SEEN)
  safeDel(STORE_VIEW) // 视图状态跟着登录态作废，避免过期后重新登录停在旧日期/旧部门
  safeDel(BUG_DRAFT_KEY) // Bug 草稿含未保存正文，登出即清，别留给下一个账号
  resetListCaches() // 列表快照与字典（模块树/人员/焦点）跟着登录态清，免得换账号看到上一个账号的数据
  // STORE_LAST_USER 故意不清：它的用途就是「下次少打一遍账号」，清掉等于这次功能白做
}

/* 记住的最后一次账号：只存账号本身，绝不存密码。
   存成明文是可以的——账号在登录表单里本来就是明文，且同一台机器上一个能打开登录页的人
   本来就能看到上一个账号（旧版也是这样）；但密码不在此列，任何情况下都不落盘。 */
export function lastUser(): string {
  const v = safeGet(STORE_LAST_USER) || ''
  return v.length > 64 ? '' : v.trim()
}

export function saveLastUser(u: string): void {
  const t = String(u || '').trim()
  if (!t) return
  safeSet(STORE_LAST_USER, t.slice(0, 64))
}

export function loadAuth(): Auth | null {
  const raw = safeGet(STORE_AUTH)
  if (!raw) return null
  let a: Auth | null = null
  try {
    a = JSON.parse(raw) as Auth
  } catch {
    a = null
  }
  if (!a || !a.token) {
    purgeAuth()
    return null
  }
  if (!a.expiresAt) a.expiresAt = jwtExpMs(a.token) // 老凭证补一次，之后写入就带上了
  if (tokenExpired(a)) {
    purgeAuth()
    authState.expiredReason = 'token'
    return null
  }
  if (!lastSeenAt()) {
    // 旧版本升级：没有使用记录，从此刻起算
    touchSeen(true)
    return a
  }
  if (isIdleExpired()) {
    purgeAuth()
    authState.expiredReason = 'idle'
    return null
  }
  touchSeen(true)
  return a
}

export function saveAuth(a: Auth): void {
  safeSet(STORE_AUTH, JSON.stringify(a))
  touchSeen(true)
}

export function isLoggedIn(): boolean {
  return !!(authState.auth && authState.auth.token)
}

/** 快到期提示的去重键（sessionStorage：同一张票据、同一标签页只弹一次） */
const EXPWARN_KEY = 'lw_h5_expwarn_v1'

/* 剩余 ≤5 分钟时提示一次，别让用户写到一半静默掉登录。
   去重按本次凭证的 expiresAt，而不是「弹过一次就一直不弹」：
   重新登录换了新 exp 后会再提醒一次。 */
export function warnIfExpiringSoon(): void {
  const a = authState.auth
  if (!a || !a.expiresAt) return
  const leftMs = a.expiresAt - Date.now()
  if (leftMs <= 0 || leftMs > 5 * 60 * 1000) return
  let warned = ''
  try {
    warned = sessionStorage.getItem(EXPWARN_KEY) || ''
  } catch {
    warned = ''
  }
  if (warned === String(a.expiresAt)) return
  try {
    sessionStorage.setItem(EXPWARN_KEY, String(a.expiresAt))
  } catch {
    /* 隐私模式下写不进去就算了，最多多弹一次 */
  }
  toast('登录将在 ' + Math.ceil(leftMs / 60000) + ' 分钟后到期，请及时保存')
}
