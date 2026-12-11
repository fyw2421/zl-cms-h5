import { todayStr } from '../lib/time'

/* 月度报表与工作统计：两页的常量、默认条件与纯计算。
   口径逐条对齐旧单文件（迁移前版本，冻结留档在 `reference/legacy/`；4803–4816、4821–4894、7592–7667、7748–7766），
   两页共用「从日志页当前日期/查看部门派生默认条件」这条规则，所以放在一起。 */

export type MonthKind = 'summary' | 'detail'

export const SUB_TITLES: Record<MonthKind, string> = {
  summary: '月度考勤汇总',
  detail: '月度考勤明细'
}

export const MONTH_IMG_API: Record<MonthKind, string> = {
  summary: '/WorkReport/GetDepartmentMonthlySummaryImage',
  detail: '/WorkReport/GetCombinedDepartmentReportImage'
}

export const MONTH_EXPORT_API: Record<MonthKind, string> = {
  summary: '/WorkReport/ExportDepartmentMonthlySummary',
  detail: '/WorkReport/ExportCombinedDepartmentReport'
}

export function monthExportName(kind: MonthKind, dept: string, year: number, month: number): string {
  return kind === 'detail'
    ? dept + '_' + year + '年' + month + '月月度考勤明细.xlsx'
    : dept + '_' + year + '年' + month + '月工作统计.xlsx'
}

/** 权限校验失败后的冷却：30s 内不再重试，避免每次进页都压两次 6s 超时 */
export const PERM_COOLDOWN_MS = 30000

export interface MonthCond {
  deptId: string
  year: number
  month: number
  /** 用户在报表里手动改过条件：此后以手动为准，直到日志页换日期/换部门 */
  pinned: boolean
}

export const BLANK_MONTH: MonthCond = { deptId: '', year: 0, month: 0, pinned: false }

/* 存储里旧版给 summary / detail 各记过一份，合并后只认一份：
   取「有年月的那份」，都有取 detail（用户最后停过的子页），都没有用空条件 */
export function validMonthView(v: unknown): MonthCond {
  const one = (s: unknown): MonthCond | null => {
    if (!s || typeof s !== 'object') return null
    const o = s as Record<string, unknown>
    const year = /^\d{4}$/.test(String(o.year)) ? Number(o.year) : 0
    const month = Number(o.month) >= 1 && Number(o.month) <= 12 ? Number(o.month) : 0
    return {
      deptId: typeof o.deptId === 'string' ? o.deptId : o.deptId != null ? String(o.deptId) : '',
      year,
      month,
      pinned: o.pinned === true
    }
  }
  const raw = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const a = one(raw.summary)
  const b = one(raw.detail)
  const pick = b && b.year && b.month ? b : a && a.year && a.month ? a : a || b
  return pick ? { ...pick } : { ...BLANK_MONTH }
}

export function dateBase(date: string): { y: number; m: number } {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '')
  if (m) {
    const y = Number(m[1])
    const mo = Number(m[2])
    if (y && mo >= 1 && mo <= 12) return { y, m: mo }
  }
  const d = new Date()
  return { y: d.getFullYear(), m: d.getMonth() + 1 }
}

/** 日志页可停在「全部部门」（空串），报表没有「全部」这个概念，回落到账号绑定部门 */
export function defaultMonthDept(viewDeptId: string, bindDeptId: string): string {
  return viewDeptId ? String(viewDeptId) : bindDeptId
}

export function fmtMonthSize(n: unknown): string {
  const v = Number(n)
  if (!isFinite(v) || v <= 0) return ''
  return v >= 1048576 ? (v / 1048576).toFixed(1) + ' MB' : Math.round(v / 1024) + ' KB'
}

/** 报表宽表（1–31 日）：宽高比 > 2 时按固定高度横向滚动，其余铺满卡宽 */
export function isWideReport(width: unknown, height: unknown): boolean {
  const w = Number(width)
  const h = Number(height)
  return w > 0 && h > 0 && w / h > 2
}

/* ---------------- 工作统计 ---------------- */

export type WsMode = 'm' | 'q' | 'r'

export interface WsCond {
  mode: WsMode
  year: number
  month: number
  quarter: number
  from: string
  to: string
  deptId: string
  pinned: boolean
}

export const BLANK_WS: WsCond = {
  mode: 'm',
  year: 0,
  month: 0,
  quarter: 0,
  from: '',
  to: '',
  deptId: '',
  pinned: false
}

export function validWs(v: unknown): WsCond {
  if (!v || typeof v !== 'object') return { ...BLANK_WS }
  const o = v as Record<string, unknown>
  const y = Number(o.year)
  return {
    mode: o.mode === 'q' || o.mode === 'r' ? o.mode : 'm',
    year: y >= 2000 && y <= 2100 ? y : 0,
    month: Number(o.month) >= 1 && Number(o.month) <= 12 ? Number(o.month) : 0,
    quarter: Number(o.quarter) >= 1 && Number(o.quarter) <= 4 ? Number(o.quarter) : 0,
    from: /^\d{4}-\d{2}-\d{2}$/.test(String(o.from)) ? String(o.from) : '',
    to: /^\d{4}-\d{2}-\d{2}$/.test(String(o.to)) ? String(o.to) : '',
    deptId: o.deptId == null ? '' : String(o.deptId),
    pinned: o.pinned === true
  }
}

export const WS_SORTS: Array<{ key: string; label: string; unit?: string }> = [
  { key: 'totalWorkHours', label: '工作总时长' },
  { key: 'workDays', label: '上班天数' },
  { key: 'employeeName', label: '姓名' }
]

export const WS_QUARTERS = ['第 1 季度', '第 2 季度', '第 3 季度', '第 4 季度']

export function wsP2(n: number): string {
  return String(n).padStart(2, '0')
}

/** 第 m 月的天数：把「下月 0 日」交给 Date 归一 */
export function wsMonthEnd(y: number, m: number): number {
  return new Date(y, m, 0).getDate()
}

/* 默认条件一律从日志页「当前日期」派生：
   按月 = 该日期所在年月；按季度 = 所在季度；
   按日期段 = 该日期所在月的 1 日 ~ 月末（与「按月」完全等价，两模式可互相对数） */
export function wsDefaults(date: string): Pick<WsCond, 'year' | 'month' | 'quarter' | 'from' | 'to'> {
  const b = dateBase(date)
  return {
    year: b.y,
    month: b.m,
    quarter: Math.floor((b.m - 1) / 3) + 1,
    from: b.y + '-' + wsP2(b.m) + '-01',
    to: b.y + '-' + wsP2(b.m) + '-' + wsP2(wsMonthEnd(b.y, b.m))
  }
}

/** 三种查询方式最后都归一成一对日期（与 PC 端实测一致） */
export function wsRange(s: WsCond): { startDate: string; endDate: string } {
  if (s.mode === 'q') {
    const sm = (s.quarter - 1) * 3 + 1
    const em = sm + 2
    return {
      startDate: s.year + '-' + wsP2(sm) + '-01',
      endDate: s.year + '-' + wsP2(em) + '-' + wsP2(wsMonthEnd(s.year, em))
    }
  }
  if (s.mode === 'r') return { startDate: s.from, endDate: s.to }
  return {
    startDate: s.year + '-' + wsP2(s.month) + '-01',
    endDate: s.year + '-' + wsP2(s.month) + '-' + wsP2(wsMonthEnd(s.year, s.month))
  }
}

export interface WsRow {
  employeeName?: string
  deptName?: string
  totalWorkHours?: number
  normalWorkdays?: number
  workDays?: number
  leaveDays?: number
  overtimeDays?: number
  averageWorkHours?: number
  attendanceAverageWorkHours?: number
  [k: string]: unknown
}

/* 接口给的是浮点数（0.78 / 5.93 / 9.07），最多两位，去掉多余的 0 */
export function fmtWsNum(v: unknown): string {
  const n = Number(v)
  if (v === null || v === undefined || !isFinite(n)) return '-'
  return String(Math.round(n * 100) / 100)
}

export function sortWsRows(rows: WsRow[], key: string, dir: 'asc' | 'desc'): WsRow[] {
  const out = rows.slice()
  if (!key) return out
  const sign = dir === 'asc' ? 1 : -1
  out.sort((a, b) => {
    if (key === 'employeeName') {
      return sign * String(a.employeeName || '').localeCompare(String(b.employeeName || ''), 'zh-Hans-CN')
    }
    return sign * ((Number(a[key]) || 0) - (Number(b[key]) || 0))
  })
  return out
}

/** 统计导出文件名：与 PC 端一致，纯时间戳，不带部门与报表名 */
export function wsExportName(d: Date): string {
  return (
    '' +
    d.getFullYear() +
    wsP2(d.getMonth() + 1) +
    wsP2(d.getDate()) +
    wsP2(d.getHours()) +
    wsP2(d.getMinutes()) +
    wsP2(d.getSeconds()) +
    '.xlsx'
  )
}

/** 视图中立：组件里取「日志页当前日期」，存储缺失时落今天 */
export function todayOr(date: string | null | undefined): string {
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayStr()
}
