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

export async function fetchDepts(): Promise<LogDept[]> {
  const r = await api<Array<{ id: number | string; deptName?: string }>>('get', '/Worklog/GetAccessibleDepartments')
  if (!r || r.code !== 0 || !Array.isArray(r.data)) {
    throw new Error((r && r.msg) || '部门列表读取异常')
  }
  return r.data.map((d) => ({ id: String(d.id), deptName: d.deptName || '未知部门' }))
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
