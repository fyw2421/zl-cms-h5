import { api } from '../lib/http'
import { LOG_PAGE_SIZE } from '../features/log'
import type { LogDept, LogRow, WorklogPayload } from '../features/log'

/* 日志接口：与 PC 端同一套（/Worklog/*），参数口径逐字照旧实现 */

interface LogBatch {
  rows: LogRow[]
  total: number
}

async function fetchLogPage(date: string, deptId: string, page: number, pageSize: number): Promise<LogBatch> {
  const r = await api<LogRow[]>('get', '/Worklog/GetWorklogs', {
    params: { date, deptId, page, pageSize }
  })
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '读取日志失败')
  const rows = Array.isArray(r.data) ? r.data : []
  const total = typeof r.count === 'number' ? r.count : rows.length
  return { rows, total }
}

/* 一个部门一天的日志可能很长（富文本正文），一次拉上万条会让首屏等好几秒。
   这里拆成「首屏一页 + 后台补页」：onFirst 立刻把第一页交给界面，函数本身仍然等整表齐了再返回，
   所以调用方拿到的结果和以前完全一致——统计按整表算，不会算少人。
   分页偏移是「页码 × 页大小」，所以每一页都用同一个 LOG_PAGE_SIZE，不能首屏 200、补页 1000。 */
export async function fetchLogs(date: string, deptId: string, onFirst?: (rows: LogRow[]) => void): Promise<LogRow[]> {
  const first = await fetchLogPage(date, deptId, 1, LOG_PAGE_SIZE)
  if (onFirst) onFirst(first.rows)
  const all = first.rows.slice()
  let page = 2
  while (all.length < first.total && first.rows.length) {
    const b = await fetchLogPage(date, deptId, page++, LOG_PAGE_SIZE)
    if (!b.rows.length) break
    all.push(...b.rows)
  }
  /* 读少了必须报错，不能拿残缺的整表冒充全量：
     偏移是「页码 × 页大小」，服务端若把 pageSize 钳小又按自己的大小算偏移，
     中间会整段跳过；人数统计会跟着算少，比报错更难发现。
     （每页都返回满 LOG_PAGE_SIZE 且总量对得上时不会走到这里） */
  if (all.length < first.total) {
    throw new Error('日志分页异常：只读到 ' + all.length + '/' + first.total + ' 条，请稍后重试')
  }
  return all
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
