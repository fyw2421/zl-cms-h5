import { safeGet, safeSet } from '../lib/storage'
import { sanitizeRich } from '../lib/html'
import type { BugModel } from './bug'

/* Bug 本地草稿：按「用户 + 记录」隔离，新建共用一槽；只存可序列化字段，附件不存；7 天过期。
   两处细节是踩出来的，别简化：
   1. 编辑态只比服务端 modifyTime 是否变了（不拿本机时钟跟服务端字符串比，手机时钟慢会误删草稿）；
   2. 已有草稿还没恢复/丢弃就又编辑时，按「这一项这次动没动」合并，别让空标题把旧描述冲掉。 */

export const BUG_DRAFT_KEY = 'lw_h5_bug_draft_v1'
const BUG_DRAFT_TTL = 7 * 24 * 3600 * 1000

export const DRAFT_FIELDS = [
  'projectId',
  'projectModuleId',
  'focusId',
  'taskId',
  'severity',
  'priority',
  'proposerId',
  'assigneeId',
  'testerId',
  'startResolveDate',
  'status',
  'resolverId',
  'resolution',
  'resolvedDate',
  'resolveActualHours',
  'closerId',
  'closedDate',
  'testStartDate',
  'testDueDate',
  'testActualHours',
  'projectName',
  'moduleName',
  'focusName',
  'taskTitle',
  'proposerName',
  'assigneeName',
  'testerName',
  'resolverName',
  'closerName'
] as const

export type DraftFieldKey = (typeof DRAFT_FIELDS)[number]
export type DraftFields = Partial<Record<DraftFieldKey, unknown>>

export interface DraftRecord {
  title: string
  desc: string
  descDirty: boolean
  fields: DraftFields
  baseModifyTime: string
  updatedAt: number
}

type DraftStore = Record<string, DraftRecord>

export function draftFieldsOf(src: Partial<BugModel> | null | undefined): DraftFields {
  const o: DraftFields = {}
  DRAFT_FIELDS.forEach((k) => {
    const v = src ? (src as Record<string, unknown>)[k] : null
    if (v !== null && v !== undefined && v !== '') o[k] = v
  })
  return o
}

function store(): DraftStore {
  try {
    const o = JSON.parse(safeGet(BUG_DRAFT_KEY) || '{}') as DraftStore
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {}
  } catch {
    return {}
  }
}

function flush(s: DraftStore): boolean {
  return safeSet(BUG_DRAFT_KEY, JSON.stringify(s || {}))
}

function userKey(userId: string | number | undefined): string {
  return 'u' + (userId ? String(userId) : 'anon') + ':'
}

export function draftKey(mode: 'new' | 'edit', id: string | number, userId: string | number | undefined): string {
  return userKey(userId) + (mode === 'edit' && id ? 'id:' + id : 'new')
}

export function draftTime(ts: number): string {
  const d = new Date(Number(ts) || 0)
  if (isNaN(d.getTime())) return ''
  const p = (n: number): string => String(n).padStart(2, '0')
  return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes())
}

export interface DraftProbe {
  mode: 'new' | 'edit'
  id: string | number
  userId: string | number | undefined
  model: BugModel
}

/** 取一份「与当前表单不一致」的草稿；内容与服务端等价时就当没有，顺手清掉 */
export function draftFind(p: DraftProbe): DraftRecord | null {
  const key = draftKey(p.mode, p.id, p.userId)
  const s = store()
  const d = s[key]
  if (!d || !d.updatedAt) return null
  if (Date.now() - Number(d.updatedAt) > BUG_DRAFT_TTL) {
    delete s[key]
    flush(s)
    return null
  }
  if (p.mode === 'edit' && Object.prototype.hasOwnProperty.call(d, 'baseModifyTime')) {
    if (String(d.baseModifyTime || '') !== String(p.model.modifyTime || '')) {
      delete s[key]
      flush(s)
      return null
    }
  }
  const sameTitle = String(d.title || '').trim() === String(p.model.title || '').trim()
  const sameDesc = !d.descDirty || sanitizeRich(d.desc || '') === sanitizeRich(p.model.description || '')
  const df = d.fields || {}
  const cf = draftFieldsOf(p.model)
  let sameFields = true
  const keys = new Set([...Object.keys(df), ...Object.keys(cf)]) as Set<DraftFieldKey>
  keys.forEach((k) => {
    const a = df[k] === undefined ? '' : df[k]
    const b = cf[k] === undefined ? '' : cf[k]
    if (String(a) !== String(b)) sameFields = false
  })
  if (sameTitle && sameDesc && sameFields) {
    delete s[key]
    flush(s)
    return null
  }
  return d
}

function mergeFields(prev: DraftFields | null, base: DraftFields, cur: DraftFields): DraftFields {
  const out: DraftFields = { ...(prev || {}) }
  const keys = new Set([...Object.keys(base), ...Object.keys(cur)]) as Set<DraftFieldKey>
  keys.forEach((k) => {
    const c = cur[k]
    const b = base[k]
    const cs = c === undefined ? '' : String(c)
    const bs = b === undefined ? '' : String(b)
    if (cs === bs) return // 这一项这次没动 → 保留旧草稿的值
    if (c === undefined) delete out[k]
    else out[k] = c
  })
  return out
}

export interface DraftPutInput extends DraftProbe {
  baseFields: DraftFields | null
  descLive: string
  descDirty: boolean
  dirty: boolean
  /** 还没处理（恢复/丢弃）的旧草稿：合并着存，不要互相覆盖 */
  pending: DraftRecord | null
}

/** 落盘；返回 true 表示写成功。写失败要靠调用方提示「改动会丢」，不能静默吞掉 */
export function draftPut(i: DraftPutInput): boolean {
  const key = draftKey(i.mode, i.id, i.userId)
  const s = store()
  let title = String(i.model.title || '')
  let desc = i.descDirty ? i.descLive : ''
  if (i.pending) {
    if (!title.trim()) title = String(i.pending.title || '')
    if (!i.descDirty && i.pending.descDirty) desc = String(i.pending.desc || '')
    if (i.dirty && !i.descDirty && !i.pending.descDirty) desc = ''
  }
  Object.keys(s).forEach((k) => {
    if (!s[k] || !s[k].updatedAt || Date.now() - Number(s[k].updatedAt) > BUG_DRAFT_TTL) delete s[k]
  })
  if (!title.trim() && !desc.trim() && !i.dirty) {
    delete s[key]
    return flush(s)
  }
  s[key] = {
    title,
    desc,
    descDirty: !!(i.descDirty || (i.pending && i.pending.descDirty)),
    fields: mergeFields(i.pending ? i.pending.fields : null, draftFieldsOf(i.baseFields as Partial<BugModel>), draftFieldsOf(i.model)),
    baseModifyTime: i.mode === 'edit' ? String(i.model.modifyTime || '') : '',
    updatedAt: Date.now()
  }
  return flush(s)
}

export function draftClear(mode: 'new' | 'edit', id: string | number, userId: string | number | undefined): void {
  const s = store()
  delete s[draftKey(mode, id, userId)]
  flush(s)
}

/** 记录被删掉后，它那份草稿也不该留下 */
export function draftDrop(id: string | number, userId: string | number | undefined): void {
  const s = store()
  delete s[userKey(userId) + 'id:' + id]
  flush(s)
}
