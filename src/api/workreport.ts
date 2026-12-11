import { api } from '../lib/http'
import { apiBlob, saveBlob } from '../lib/blob'
import { MONTH_EXPORT_API, MONTH_IMG_API } from '../features/workreport'
import type { MonthKind, MonthCond, WsRow } from '../features/workreport'

/* 月度报表与工作统计的接口。参数口径逐字照旧实现：
   报表按 deptId/year/month，统计按 startDate/endDate（+可选 deptIds）。 */

export interface ReportDept {
  id: string
  deptName: string
}

/** 报表部门与日志的可访问部门不同源：这里是全部门列表（pageSize 1000 一次取完） */
export async function fetchReportDepts(): Promise<ReportDept[]> {
  const r = await api<Array<{ id: number | string; deptName?: string }>>('get', '/dept/GetDepts', {
    params: { page: 1, pageSize: 1000 }
  })
  if (!r || r.code !== 0 || !Array.isArray(r.data)) throw new Error((r && r.msg) || '部门列表读取异常')
  return r.data.map((d) => ({ id: String(d.id), deptName: d.deptName || '部门 ' + d.id }))
}

/** 权限：只认 work:status（确认报表的权限）。6s 短超时，与旧版一致 */
export async function fetchPerms(): Promise<string[]> {
  const r = await api<{ permissions?: string[] }>('get', '/Value/GetCurrentPermissions', { timeoutMs: 6000 })
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '权限读取失败')
  const list = (r.data && r.data.permissions) || []
  return Array.isArray(list) ? list : []
}

export function monthParams(s: MonthCond): { deptId: number; year: number; month: number } {
  return { deptId: Number(s.deptId), year: s.year, month: s.month }
}

/** 0 = 未确认，1 = 已确认；NaN 交给调用方按「未确认」保守处理 */
export async function fetchConfirmStatus(params: { deptId: number; year: number; month: number }): Promise<number> {
  const r = await api<{ status?: number }>('get', '/WorkReport/GetWorkStatusConfirms', { params })
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '确认状态读取失败')
  return Number(r.data && r.data.status)
}

export interface ReportImage {
  /** data:image/png;base64,… 直接给 <img src> 用 */
  src: string
  meta: { width?: number; height?: number; fileSize?: number; generatedAt?: string } | null
}

export async function fetchReportImage(
  kind: MonthKind,
  params: { deptId: number; year: number; month: number }
): Promise<ReportImage> {
  const r = await api<{ imageData?: string; imageFormat?: string; width?: number; height?: number; fileSize?: number; generatedAt?: string }>(
    'get',
    MONTH_IMG_API[kind],
    { params }
  )
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '报表读取失败')
  const d = r.data || {}
  const fmt = (d.imageFormat || 'png').replace(/^image\//, '')
  const src = d.imageData ? 'data:image/' + fmt + ';base64,' + d.imageData : ''
  return {
    src,
    meta: src
      ? { width: d.width, height: d.height, fileSize: d.fileSize, generatedAt: d.generatedAt }
      : null
  }
}

export async function confirmReport(params: { deptId: number; year: number; month: number }): Promise<void> {
  const r = await api('post', '/WorkReport/ConfirmWorkStatus', {
    body: {
      deptId: params.deptId,
      year: params.year,
      month: params.month,
      remark: '报表确认于 ' + new Date().toLocaleString('zh-CN')
    }
  })
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '确认失败')
}

/** 导出前按旧版口径再复查一次确认状态（与 PC 一致），0 表示不能导 */
export async function exportMonthReport(kind: MonthKind, cond: MonthCond, filename: string): Promise<void> {
  const blob = await apiBlob(MONTH_EXPORT_API[kind], monthParams(cond))
  saveBlob(blob, filename)
}

/* ---------------- 工作统计 ---------------- */

export async function fetchStatDepts(): Promise<ReportDept[]> {
  const r = await api<Array<{ id: number | string; deptName?: string }>>('get', '/WorkStatistics/GetAccessibleDepartments')
  if (!r || r.code !== 0 || !Array.isArray(r.data)) throw new Error((r && r.msg) || '部门读取异常')
  return r.data.map((d) => ({ id: String(d.id), deptName: d.deptName || '部门 ' + d.id }))
}

export async function fetchStatistics(
  startDate: string,
  endDate: string,
  deptId: string
): Promise<WsRow[]> {
  const params: Record<string, string> = { startDate, endDate }
  if (deptId) params.deptIds = deptId
  const r = await api<WsRow[]>('get', '/WorkStatistics/GetWorkStatistics', { params })
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '统计读取失败')
  return Array.isArray(r.data) ? r.data : []
}

export async function exportStatistics(startDate: string, endDate: string, deptId: string, filename: string): Promise<void> {
  const params: Record<string, string> = { startDate, endDate }
  if (deptId) params.deptIds = deptId
  const blob = await apiBlob('/WorkStatistics/ExportWorkStatistics', params)
  saveBlob(blob, filename)
}
