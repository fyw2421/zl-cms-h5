import { api } from '../lib/http'
import { LOG_PAGE_SIZE } from '../features/log'
import type { LogDept, LogRow, WorklogPayload } from '../features/log'

/* 日志接口：与 PC 端同一套（/Worklog/*），参数口径逐字照旧实现 */

export async function fetchLogs(date: string, deptId: string): Promise<LogRow[]> {
  const r = await api<LogRow[]>('get', '/Worklog/GetWorklogs', {
    params: { date, deptId, page: 1, pageSize: LOG_PAGE_SIZE }
  })
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '读取日志失败')
  return Array.isArray(r.data) ? r.data : []
}

/* 可访问部门：接口通但没给出列表要和「请求失败」分开——
   旧版对前者只挂一条 warn 并保留上一次的列表，对后者才报错清空。
   返回 list: null 表示业务异常（附接口 msg），由调用方决定提示口径 */
export async function fetchDepts(): Promise<{ list: LogDept[] | null; msg?: string }> {
  const r = await api<Array<{ id: number | string; deptName?: string }>>('get', '/Worklog/GetAccessibleDepartments')
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '部门列表读取异常')
  if (!Array.isArray(r.data)) return { list: null, msg: r.msg || '' }
  return { list: r.data.map((d) => ({ id: String(d.id), deptName: d.deptName || '未知部门' })) }
}

export async function saveWorklog(payload: WorklogPayload): Promise<void> {
  const r = await api('post', '/Worklog/SaveWorklog', { body: payload })
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '提交失败')
}

/** 提交部门日志：成功后服务端返回的 msg 直接展示（旧版就是这么提示的） */
export async function saveDeptWorklog(date: string, deptId: string): Promise<string> {
  const r = await api<unknown>('post', '/Worklog/SaveDeptWorklog', { body: { date, deptId } })
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '提交部门日志失败')
  return r.msg || '提交部门日志成功'
}

/** 部门日志截图的门控：服务端确认当日部门日志已提交（data 为真才允许预览） */
export async function confirmDeptSubmit(date: string, deptId: string): Promise<boolean> {
  const r = await api<unknown>('get', '/Worklog/ConfirmDeptWorklogSubmit', { params: { date, deptId } })
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '部门日志预览失败')
  return !!r.data
}
