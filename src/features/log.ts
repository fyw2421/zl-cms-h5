import { safeDel, safeGet, safeSet } from '../lib/storage'
import { calcHours, hasOverlap, isFiveStep, nowHHmm, timeOnly, toMinutes, todayStr } from '../lib/time'
import type { TimeSlot } from '../lib/time'

/* 日志（我的日志 / 部门日志）的纯逻辑：状态词表、表单基线、草稿与否的判据、提交校验、
   本机草稿与缓存。全部照旧单文件的口径搬，视图只负责把它们接起来。 */

export type WorkStatus = 'normal' | 'leave' | 'morning_leave' | 'afternoon_leave'

export const STATUS_LABEL: Record<WorkStatus, string> = {
  normal: '正常上班',
  leave: '全天请假',
  morning_leave: '上午请假',
  afternoon_leave: '下午请假'
}

/** 状态按钮的顺序：与旧版 .seg 中四个按钮的顺序一致 */
export const STATUS_ORDER: Array<[WorkStatus, string]> = [
  ['normal', STATUS_LABEL.normal],
  ['leave', STATUS_LABEL.leave],
  ['morning_leave', STATUS_LABEL.morning_leave],
  ['afternoon_leave', STATUS_LABEL.afternoon_leave]
]

/** 日志一页的条数：首屏先拿这一页，其余页在后台补齐，最终仍是整表口径——
    统计（总人数/未填写）按整表算，不能拿首屏页冒充。
    注意分页是按「页码 × 页大小」算偏移的，翻页必须沿用同一个页大小，不能首屏 200、后面 1000 */
export const LOG_PAGE_SIZE = 200

/** 部门日志一旦提交，当天这条日志就定了：状态/内容/时间段全部只读 */
export const LOCK_MSG = '部门日志已提交，本日日志已锁定，不能再修改'

export interface LogForm {
  workStatus: WorkStatus
  workContent: string
  workTimeSlots: TimeSlot[]
}

export interface LogRow {
  userId?: string | number
  deptId?: string | number
  realName?: string
  workStatus?: string
  workContent?: string
  workHours?: number | string | null
  workTimeSlots?: Array<{ startTime?: string; endTime?: string }>
  isDeptSubmit?: number | string | boolean
  [k: string]: unknown
}

export interface LogDept {
  id: string
  deptName: string
}

/* ---------- 表单基线 ---------- */

export function defaultSlotsFor(status: WorkStatus): TimeSlot[] {
  if (status === 'leave') return []
  if (status === 'morning_leave') return [{ startTime: '13:30', endTime: '17:30' }]
  if (status === 'afternoon_leave') return [{ startTime: '09:00', endTime: '12:00' }]
  return [
    { startTime: '09:00', endTime: '12:00' },
    { startTime: '13:30', endTime: '17:30' }
  ]
}

export function blankForm(): LogForm {
  return { workStatus: 'normal', workContent: '', workTimeSlots: defaultSlotsFor('normal') }
}

function statusOf(v?: string): WorkStatus {
  return v && STATUS_LABEL[v as WorkStatus] ? (v as WorkStatus) : 'normal'
}

/** 服务端记录对应的「基线表单」：草稿脏不脏都跟它比 */
export function baseFormFor(serverLog: LogRow | null): LogForm {
  if (!serverLog) return blankForm()
  return {
    workContent: serverLog.workContent || '',
    workStatus: statusOf(serverLog.workStatus),
    workTimeSlots: (serverLog.workTimeSlots || []).map((s) => ({
      startTime: timeOnly(s.startTime),
      endTime: timeOnly(s.endTime)
    }))
  }
}

/** 时段顺序无关地归一化，避免服务端返回顺序差异造成误判 */
export function normSlotsForCompare(slots: TimeSlot[] | undefined): string {
  return (Array.isArray(slots) ? slots : [])
    .map((s) => (timeOnly(s.startTime) || '') + '~' + (timeOnly(s.endTime) || ''))
    .sort()
    .join('|')
}

/** 内容 / 状态 / 时间段任一异于服务端记录（无记录则异于初始态）即为脏 */
export function draftDirty(form: LogForm | null | undefined, serverLog: LogRow | null): boolean {
  const f = form || blankForm()
  const b = baseFormFor(serverLog)
  return (
    (f.workContent || '').trim() !== (b.workContent || '').trim() ||
    statusOf(f.workStatus) !== b.workStatus ||
    normSlotsForCompare(f.workTimeSlots) !== normSlotsForCompare(b.workTimeSlots)
  )
}

export function formFromLog(log: LogRow): LogForm {
  return baseFormFor(log)
}

export function formFromDraft(form: LogForm): LogForm {
  const status = statusOf(form.workStatus)
  return {
    workStatus: status,
    workContent: form.workContent || '',
    workTimeSlots: Array.isArray(form.workTimeSlots) ? form.workTimeSlots : defaultSlotsFor(status)
  }
}

/** 已提交的判据：有线上记录且正文非空（接口没有提交时间字段，不编造时间） */
export function hasSubmittedLog(log: LogRow | null): boolean {
  return !!(log && (log.workContent || '').trim())
}

export function isSubmittedFlag(v: number | string | boolean | undefined): boolean {
  return Number(v) === 1
}

/* ---------- 校验与提交体 ---------- */

/** 返回空串表示通过；文案逐字沿用旧版，服务端拒绝时用户能对上号 */
export function validateForm(form: LogForm, date: string): string {
  if (!form.workContent.trim()) return '请填写工作内容'

  for (let i = 0; i < form.workTimeSlots.length; i++) {
    const s = form.workTimeSlots[i]
    if (!s.startTime || !s.endTime) return '请完善时间段信息'
    if (!isFiveStep(s.startTime) || !isFiveStep(s.endTime)) return '时间必须是 5 分钟的倍数'
    const a = toMinutes(s.startTime)
    const b = toMinutes(s.endTime)
    if (a === null || b === null) return '时间段格式不正确'
    if (a >= b) return '开始时间必须早于结束时间'
    if (hasOverlap(form.workTimeSlots, s, i)) return '时间段不能交叉重复'
    /* 服务端规则（已实测）：当天日志的结束时间不能晚于当前时间 */
    if (date === todayStr() && s.endTime > nowHHmm()) {
      return '结束时间不能晚于当前时间（' + nowHHmm() + '）'
    }
  }
  return ''
}

/** PC 端请求体里的 id 是数字；提交体必须还原成数字，否则服务端按「跨部门/他人」分支校验 */
export function numId(v: string | number | null | undefined): number | string | null {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return isFinite(n) ? n : v
}

export interface WorklogPayload {
  workHours: number
  workContent: string
  workStatus: WorkStatus
  workTimeSlots: Array<{ startTime: string | null; endTime: string | null }>
  date: string
  userId: number | string | null
  deptId: number | string | null
}

export function buildSubmitPayload(
  form: LogForm,
  date: string,
  userId: string | number | null | undefined,
  deptId: string | number | null | undefined
): WorklogPayload {
  return {
    workHours: calcHours(form.workTimeSlots),
    workContent: form.workContent.trim(),
    workStatus: form.workStatus,
    workTimeSlots: form.workTimeSlots.map((s) => ({
      startTime: timeOnly(s.startTime) ? date + ' ' + timeOnly(s.startTime) : null,
      endTime: timeOnly(s.endTime) ? date + ' ' + timeOnly(s.endTime) : null
    })),
    date,
    userId: numId(userId),
    deptId: numId(deptId)
  }
}

/* ---------- 本机草稿 ---------- */

export const DRAFT_PREFIX = 'lw_h5_draft_' // 按 用户|日期|提交部门 隔离

export interface LocalDraft {
  form: LogForm
  at: number
}

/** 未绑定部门时 fallback 到「正在查看的部门」，与旧版一致（否则草稿会全落在一个 none 键上） */
export function draftKeyFor(userId: string, date: string, submitDeptId: string, viewDeptId: string): string {
  return DRAFT_PREFIX + (userId || 'anon') + '|' + date + '|' + (submitDeptId || viewDeptId || 'none')
}

export function readDraft(key: string): LocalDraft | null {
  try {
    const raw = safeGet(key)
    if (!raw) return null
    const d = JSON.parse(raw) as LocalDraft
    if (!d || !d.form) return null
    return d
  } catch {
    return null
  }
}

export function saveDraft(key: string, form: LogForm): void {
  try {
    safeSet(key, JSON.stringify({ form, at: Date.now() }))
  } catch {
    /* 存储失败静默 */
  }
}

export function dropDraft(key: string): void {
  try {
    safeDel(key)
  } catch {
    /* 忽略 */
  }
}

/** 清理旧版无 userId 的草稿键（旧格式 日期|部门，仅 2 段），避免孤儿键长期残留 */
export function pruneLegacyDrafts(): void {
  try {
    const drop: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || k.indexOf(DRAFT_PREFIX) !== 0) continue
      if (k.slice(DRAFT_PREFIX.length).split('|').length !== 3) drop.push(k)
    }
    drop.forEach((k) => safeDel(k))
  } catch {
    /* 存储不可用静默 */
  }
}

/* ---------- 本机缓存（断网回退） ---------- */

export const CACHE_PREFIX = 'lw_h5_cache_'
/* 缓存与草稿的键里都带日期，只保留最近 7 天 + 当前维度 */
const STORE_KEEP_DAYS = 7
/* 体积预算（UTF-16 码元近似）：1000 行 × 两键 ≈ 711K 码元/天，7 天正好贴到 5MB 上限 */
const STORE_BUDGET_CHARS = 2 * 1024 * 1024

function cacheKeyFor(date: string, deptId: string): string {
  return CACHE_PREFIX + date + '_' + (deptId || 'all')
}

function storageCutoff(): string {
  const d = new Date(Date.now() - STORE_KEEP_DAYS * 86400000)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

function storageDateOf(k: string): string {
  // 缓存键 lw_h5_cache_<date>_<dept|all|mine_x>；草稿键 lw_h5_draft_<uid>|<date>|<dept>
  let d = ''
  if (k.indexOf(CACHE_PREFIX) === 0) d = k.slice(CACHE_PREFIX.length).split('_')[0] || ''
  else if (k.indexOf(DRAFT_PREFIX) === 0) d = k.slice(DRAFT_PREFIX.length).split('|')[1] || ''
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '' // 认不出日期的一律不动，避免误删
}

/* 默认档：只删超保留期的键，再按体积预算从最旧日期淘汰超额缓存；
   aggressive 档：近期缓存全部让位（草稿始终保留），仅在配额写不进去时使用。 */
export function pruneLogStorage(keepKey: string, aggressive: boolean): number {
  try {
    const cutoff = storageCutoff()
    const stale: string[] = []
    const recent: Array<{ k: string; d: string }> = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (!k || k === keepKey) continue
      const d = storageDateOf(k)
      if (!d) continue
      if (d < cutoff) stale.push(k)
      else if (k.indexOf(CACHE_PREFIX) === 0) recent.push({ k, d })
    }
    const drop = stale.slice()
    if (aggressive) {
      recent.forEach((e) => drop.push(e.k))
    } else {
      const items = recent.map((e) => ({ k: e.k, d: e.d, size: e.k.length + (safeGet(e.k) || '').length }))
      items.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0))
      let used = items.reduce((n, e) => n + e.size, 0)
      for (let j = 0; j < items.length && used > STORE_BUDGET_CHARS; j++) {
        drop.push(items[j].k)
        used -= items[j].size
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

export function readCache(date: string, deptId: string): LogRow[] | null {
  const raw = safeGet(cacheKeyFor(date, deptId))
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as LogRow[]
    return Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

function writeCacheJson(date: string, deptId: string, json: string): void {
  safeSet(cacheKeyFor(date, deptId), json)
}

/* pageSize=1e4 后整表 JSON 可达 3MB+，超过预算：大响应按用途降级——
   mineOnly=true（我的日志键）只留当前用户那行，并把「部门当日是否已提交」折叠进去；
   部门视图键超预算不缓存（明确报读取失败，优于写空表冒充「当日暂无日志」）。 */
export function writeLogCache(args: {
  date: string
  deptId: string
  rows: LogRow[]
  json?: string
  mineOnly: boolean
  userId: string
}): void {
  const s = args.json || JSON.stringify(args.rows)
  if (s.length <= STORE_BUDGET_CHARS) {
    writeCacheJson(args.date, args.deptId, s)
    return
  }
  if (!args.mineOnly) return
  const row = args.rows.filter((r) => String(r.userId) === args.userId)[0]
  if (!row) return // 当天没有我的记录：不写合成行，让提交按钮按「未读到」置灰
  const deptSubmitted = args.rows.some((r) => isSubmittedFlag(r.isDeptSubmit))
  const compact: LogRow = { ...row, isDeptSubmit: deptSubmitted ? 1 : 0 }
  writeCacheJson(args.date, args.deptId, JSON.stringify([compact]))
}
