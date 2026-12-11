import { STORE_VIEW, authState } from './auth'
import { safeGet, safeSet } from './storage'

/* lw_h5_view_v1 是全站共用的一只抽屉：日志页存 date/tab/viewDeptId，
   月度报表存 monthView，工作统计存 ws。谁写谁只能改自己那几把钥匙——
   整体覆盖会把别的页面的记忆抹掉（旧实现踩过这个坑，注释里写了「别把后面的报表页配置抹掉」）。 */

export interface ViewState {
  date?: string | null
  tab?: string | null
  viewDeptId?: string | null
  monthView?: unknown
  ws?: unknown
}

/** 读原始视图状态；结构不对一律当没有，调用方各自做字段校验 */
export function readViewState(): ViewState | null {
  const raw = safeGet(STORE_VIEW)
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as unknown
    return v && typeof v === 'object' ? (v as ViewState) : null
  } catch {
    return null
  }
}

/** 合并写：只覆盖传入的字段，其余原样保留 */
export function patchViewState(patch: Record<string, unknown>): void {
  if (!authState.auth) return
  const base: Record<string, unknown> = {}
  const cur = readViewState()
  if (cur) {
    Object.keys(cur).forEach((k) => {
      base[k] = (cur as Record<string, unknown>)[k]
    })
  }
  Object.keys(patch).forEach((k) => {
    base[k] = patch[k]
  })
  safeSet(STORE_VIEW, JSON.stringify(base))
}
