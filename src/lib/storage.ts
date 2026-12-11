import { setNotice } from './notices'

/* 本机存储的唯一出入口：localStorage 在隐私模式、配额写满、被浏览器策略禁用时
   都可能直接抛异常，散落的 getItem/setItem 会让「刷新后掉登录」这类问题无从查起。 */

const CACHE_PREFIX = 'lw_h5_cache_'

export function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function isQuotaError(e: unknown): boolean {
  const err = e as { name?: string; code?: number } | null
  if (!err) return false
  return (
    err.name === 'QuotaExceededError' ||
    err.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    err.code === 22 ||
    err.code === 1014
  )
}

/* 分两级腾空间：先回收本站缓存（lw_h5_cache_*），仍写不进去才把近期缓存一起让位。
   草稿与登录态始终不动——清掉它们等于把用户正在写的内容删了。 */
function pruneStorage(aggressive: boolean): boolean {
  let removed = 0
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.indexOf(CACHE_PREFIX) === 0) keys.push(k)
    }
    // aggressive=false 时只清一半，留给下一次写入机会，避免一次把可视化缓存全废掉
    const limit = aggressive ? keys.length : Math.ceil(keys.length / 2)
    for (let i = 0; i < limit; i++) {
      localStorage.removeItem(keys[i])
      removed++
    }
  } catch {
    return false
  }
  return removed > 0
}

let storageFullNoticed = false

function warnStorageFull(isAuth: boolean): void {
  if (storageFullNoticed) return
  storageFullNoticed = true
  // 与旧版一致：存储写满是「持续状态」，挂顶部通知条而不是飘一条 toast
  setNotice(
    'storage',
    'error',
    (isAuth ? '本机存储已满，登录状态可能无法在刷新后保留' : '本机存储已满，草稿可能无法保存') +
      '，请在浏览器设置中清理本站数据后重试。'
  )
}

export function safeSet(key: string, val: string): boolean {
  try {
    localStorage.setItem(key, val)
    return true
  } catch (e) {
    if (!isQuotaError(e)) return false
    for (const aggressive of [false, true]) {
      if (!pruneStorage(aggressive)) continue
      try {
        localStorage.setItem(key, val)
        return true
      } catch (e2) {
        if (!isQuotaError(e2)) return false
      }
    }
    warnStorageFull(key === 'lw_h5_auth_v1')
    return false
  }
}

export function safeDel(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    /* 忽略 */
  }
}
