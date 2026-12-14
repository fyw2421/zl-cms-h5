import { reactive } from 'vue'
import type { NetKind } from './http'

/* 顶部常驻提示条（旧版 #noticeArea 的等价物）。
   和 toast 的分工：toast 只报「刚发生的一下」，飘走就没了；通知条是「当前状态」——
   读失败、走了本机缓存、部门列表异常、存储写满，都必须一直挂在那儿，用户回来还看得见。
   分槽是为了互不覆盖：一次刷新里「我的日志」和「部门日志」可能同时失败，
   按槽存 + 固定顺序渲染，和旧版 Object.keys 的插入顺序一致。 */

export type NoticeType = 'info' | 'warn' | 'error'

interface NoticeEntry {
  type: NoticeType
  msg: string
  kind?: NetKind
}

export const notices = reactive<Record<string, NoticeEntry>>({})

/* 网络类故障合并成一个槽：离线时部门列表/我的日志/部门日志会同时失败，
   三个槽各弹一条「连不上后端」太吵。业务错误仍走各自的分槽。 */
const NET_PRIORITY: Record<NetKind, number> = { http5xx: 4, timeout: 3, offline: 2, unreachable: 1 }

/* 读请求失败的统一文案：float 提示用、ApiError.message 也用，所以只有这一份。
   反向依赖是安全的——本文件对 http 只有 type import（编译后消失），不会成环。 */
export const NET_MSGS: Record<NetKind, string> = {
  timeout: '服务器响应超时，可能正在维护或网络很慢；仅显示本机缓存，仅供查看，内容可能不是最新，请稍后重试。',
  http5xx: '服务器暂时故障，仅显示本机缓存，仅供查看，内容可能不是最新，请稍后重试。',
  offline: '手机当前未联网，仅显示本机缓存，仅供查看，内容可能不是最新，请检查网络后刷新。',
  unreachable: '无法连接到服务器（服务未启动或网络异常），仅显示本机缓存，仅供查看，内容可能不是最新。'
}

function netKindOf(e: unknown): NetKind {
  const k = (e as { kind?: NetKind } | null)?.kind
  if (k && k in NET_PRIORITY) return k
  const m = e instanceof Error ? e.message : String(e || '')
  if (m.indexOf('请求超时') >= 0 || m.indexOf('响应超时') >= 0) return 'timeout'
  if (m.indexOf('服务器暂时故障') >= 0) return 'http5xx'
  return 'unreachable'
}

export function setNotice(key: string, type: NoticeType, msg: string): void {
  notices[key] = { type, msg }
}

export function clearNotice(keys?: string | string[]): void {
  if (!keys) {
    Object.keys(notices).forEach((k) => delete notices[k])
    return
  }
  const list = Array.isArray(keys) ? keys : [keys]
  list.forEach((k) => delete notices[k])
}

/* 越能精确定位原因的越优先，避免先到的笼统提示把后到的精确原因冲掉 */
export function setNetNotice(e: unknown): void {
  const kind = netKindOf(e)
  const prev = notices.net && notices.net.kind
  if (prev && NET_PRIORITY[kind] <= NET_PRIORITY[prev]) return
  const msg =
    e && typeof e === 'object' && (e as { kind?: NetKind }).kind && (e as Error).message
      ? (e as Error).message
      : NET_MSGS[kind]
  ;['depts', 'my', 'dept', 'offline'].forEach((k) => delete notices[k])
  notices.net = { type: 'warn', msg, kind }
}

export function clearNetNotice(): void {
  if (notices.net) delete notices.net
}
