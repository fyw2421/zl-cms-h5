import type { Option } from '../api/lists'
import type { ListItem, ListFilter } from './lists'

/* 列表壳的内存缓存。组件离开路由就被卸载，rows/page/tab/filter 会跟着没，
   于是「点进详情再返回」等于整套重来。这里把这份状态提到模块级，口径照旧版 state.mine：

   - 单槽：只记最近一次的列表（旧版 lastKey 也是全局一份）。换到另一张列表等于换页，
     旧版会清条件重查，这里同理——切 kind 时旧槽自然失效。
   - 命中条件：同 kind、phase 为 ok/empty。旧版就是 `s.lastKey === mfKey(kind) && ok/empty` 短路。
   - 字典（模块树/人员/焦点树）跟着登录会话走，登出由 auth.purgeAuth 清空。 */

export type ListPhase = 'ok' | 'empty' | 'error'

export interface ListSnapshot {
  /** 条件指纹，取自 features/lists 的 mfKey：条件变了就不能复用 */
  key: string
  tab: string
  filter: ListFilter
  rows: ListItem[]
  total: number
  page: number
  phase: ListPhase
  err: string
}

let current: { kind: string; snap: ListSnapshot } | null = null

/* 只有「从详情返回」才复用快照。从首页重新点进来要走一次查询——
   实测旧版就是这么分的：详情返回 0 请求，首页再进 1 条列表请求。 */
let returnTo: string | null = null

export const listDict: {
  modules: Option[] | null
  people: Option[] | null
  focuses: Option[] | null
} = { modules: null, people: null, focuses: null }

export function readSnapshot(kind: string): ListSnapshot | null {
  return current && current.kind === kind ? current.snap : null
}

export function writeSnapshot(kind: string, snap: ListSnapshot): void {
  current = { kind, snap }
}

/** 进详情前打标：回来这一趟允许复用快照 */
export function markReturn(kind: string): void {
  returnTo = kind
}

/** 取一次就消费掉，避免下次从首页进来也误判成「返回」 */
export function takeReturn(kind: string): boolean {
  const hit = returnTo === kind
  returnTo = null
  return hit
}

/** 记录被改过（新增/编辑/删除/详情刷新）：下次进入列表要重查 */
export function dropSnapshot(): void {
  current = null
}

export function resetListCaches(): void {
  current = null
  returnTo = null
  listDict.modules = null
  listDict.people = null
  listDict.focuses = null
}
