import { setNotice } from './notices'

/* 本机存储的唯一出入口：localStorage 在隐私模式、配额写满、被浏览器策略禁用时
   都可能直接抛异常，散落的 getItem/setItem 会让「刷新后掉登录」这类问题无从查起。 */

const CACHE_PREFIX = 'lw_h5_cache_'
const DRAFT_PREFIX = 'lw_h5_draft_'

/* 保留期与体积预算：键里都带日期，只留最近 7 天 + 当前维度。
   预算按 UTF-16 码元近似，1000 行 × 两键约 711K 码元/天，7 天正好贴到 5MB 上限。 */
const KEEP_DAYS = 7
export const CACHE_BUDGET_CHARS = 2 * 1024 * 1024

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

function cutoffDay(): string {
  const d = new Date(Date.now() - KEEP_DAYS * 86400000)
  return (
    d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
  )
}

/** 从键名里读日期：缓存键 `lw_h5_cache_<date>_<dept>`，草稿键 `lw_h5_draft_<uid>|<date>|<dept>` */
function dayOfKey(k: string): string {
  let d = ''
  if (k.indexOf(CACHE_PREFIX) === 0) d = k.slice(CACHE_PREFIX.length).split('_')[0] || ''
  else if (k.indexOf(DRAFT_PREFIX) === 0) d = k.slice(DRAFT_PREFIX.length).split('|')[1] || ''
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : ''
}

/* 淘汰的唯一实现：先删超保留期的键，再按「最旧日期优先」删到预算内；
   aggressive 档只在配额真写不进去时用，把近期缓存也一起让位（草稿始终不动）。
   原先是两套策略并存——这里按枚举顺序乱删一半，features/log 按日期删最旧——
   配额压力下精挑细选留下的近期缓存可能被前者一次抹掉，断网回退直接失效。 */
export function pruneCacheStorage(keepKey: string, aggressive: boolean): number {
  try {
    const cutoff = cutoffDay()
    const stale: string[] = []
    const recent: Array<{ k: string; d: string; size: number }> = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || k === keepKey) continue
      const d = dayOfKey(k)
      if (!d) continue // 认不出日期的一律不动，避免误删
      if (d < cutoff) stale.push(k)
      else if (k.indexOf(CACHE_PREFIX) === 0) recent.push({ k, d, size: k.length + (safeGet(k) || '').length })
    }
    const drop = stale.slice()
    if (aggressive) {
      recent.forEach((e) => drop.push(e.k))
    } else {
      recent.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0))
      let used = recent.reduce((n, e) => n + e.size, 0)
      for (let j = 0; j < recent.length && used > CACHE_BUDGET_CHARS; j++) {
        drop.push(recent[j].k)
        used -= recent[j].size
      }
    }
    drop.forEach((k) => {
      try {
        localStorage.removeItem(k)
      } catch {
        /* 忽略 */
      }
    })
    return drop.length
  } catch {
    return 0
  }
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
      if (!pruneCacheStorage(key, aggressive)) continue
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
