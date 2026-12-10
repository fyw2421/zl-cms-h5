import { sanitizeRich, stripTags } from '../lib/html'

/* Bug 表单的模型与提交流程：
   保存照 PC 端 submit 的做法——整条记录克隆一份，只改可编辑字段，删掉四个预计/本质工时，
   再删空值。不重建对象：UpdateBug 是整体覆盖，少传 createTime 之类的只读字段就会把原值冲空。 */

export const BUG_STATUS_ITEMS: Array<[string, string]> = [
  ['active', '激活'],
  ['resolved', '已解决'],
  ['closed', '已关闭']
]
export const BUG_SEV_ITEMS: Array<[string, string]> = [
  ['low', '轻微'],
  ['medium', '一般'],
  ['high', '严重'],
  ['critical', '致命']
]
export const BUG_PRIO_ITEMS: Array<[string, string]> = [
  ['low', '低'],
  ['medium', '中'],
  ['high', '高'],
  ['critical', '紧急']
]
export const BUG_RES_ITEMS: Array<[string, string]> = [
  ['design_as_is', '设计如此'],
  ['duplicate', '重复Bug'],
  ['external_cause', '外部原因'],
  ['resolved', '已解决'],
  ['cannot_reproduce', '无法重现'],
  ['postponed', '延期处理'],
  ['wont_fix', '不予解决']
]

export interface BugModel {
  id: number
  code: string
  objectId: string
  title: string
  description: string
  remark: string
  projectId: number | null
  projectModuleId: number | null
  focusId: number | null
  taskId: number | null
  severity: string
  priority: string
  status: string
  proposerId: number | null
  assigneeId: number | null
  testerId: number | null
  startResolveDate: string
  resolverId: number | null
  resolution: string
  resolvedDate: string
  resolveActualHours: number
  closerId: number | null
  closedDate: string
  testStartDate: string
  testDueDate: string
  testActualHours: number
  /** 服务端回带的名字字段：ID 一变就要跟着换，否则整条克隆会出现「新 ID + 旧名称」 */
  projectName?: string
  moduleName?: string
  focusName?: string
  taskTitle?: string
  proposerName?: string
  assigneeName?: string
  testerName?: string
  resolverName?: string
  closerName?: string
  [k: string]: unknown
}

export function bugBlankModel(userId: string | number | undefined): BugModel {
  return {
    id: 0,
    code: '',
    objectId: '',
    title: '',
    description: '',
    remark: '',
    projectId: null,
    projectModuleId: null,
    focusId: null,
    taskId: null,
    severity: 'medium',
    priority: 'medium',
    status: 'active',
    proposerId: userId ? Number(userId) : null,
    assigneeId: null,
    testerId: null,
    startResolveDate: '',
    resolverId: null,
    resolution: '',
    resolvedDate: '',
    resolveActualHours: 0,
    closerId: null,
    closedDate: '',
    testStartDate: '',
    testDueDate: '',
    testActualHours: 0
  }
}

/* datetime-local 的值是 YYYY-MM-DDTHH:mm，服务端存 YYYY-MM-DD HH:mm:ss */
export function bugDtIn(v: unknown): string {
  if (!v) return ''
  return String(v).replace('T', ' ').slice(0, 16).replace(' ', 'T')
}
export function bugDtOut(v: unknown): string {
  if (!v) return ''
  const s = String(v).replace('T', ' ')
  return s.length === 16 ? s + ':00' : s
}
export function bugDtText(v: unknown): string {
  if (!v) return ''
  return String(v).replace('T', ' ').slice(0, 16)
}

export interface BugPayloadInput {
  model: BugModel
  /** 描述在编辑区里的实时 HTML（未保存前不写回 model） */
  descLive: string
  descDirty: boolean
  /** 切片二才接附件；先留出接口，未选附件时不覆盖服务端原值 */
  files?: Array<{ id?: string | number }>
}

export function bugPayload({ model: m, descLive, descDirty, files = [] }: BugPayloadInput): Record<string, unknown> {
  const o: Record<string, unknown> = {}
  Object.keys(m).forEach((k) => {
    o[k] = m[k]
  })
  o.id = m.id || 0
  o.title = String(m.title || '').trim()
  o.description = descDirty ? sanitizeRich(descLive) : String(m.description || '')
  o.remark = String(m.remark || '')
  o.projectId = m.projectId ? Number(m.projectId) : null
  o.projectModuleId = m.projectModuleId ? Number(m.projectModuleId) : null
  o.focusId = m.focusId ? Number(m.focusId) : null
  o.taskId = m.taskId ? Number(m.taskId) : null
  o.severity = m.severity || 'medium'
  o.priority = m.priority || 'medium'
  o.status = m.status || 'active'
  o.proposerId = m.proposerId ? Number(m.proposerId) : null
  o.assigneeId = m.assigneeId ? Number(m.assigneeId) : null
  o.testerId = m.testerId ? Number(m.testerId) : null
  o.startResolveDate = m.startResolveDate || ''
  o.resolverId = m.resolverId ? Number(m.resolverId) : null
  o.resolution = m.resolution || ''
  o.resolvedDate = m.resolvedDate || ''
  o.resolveActualHours = Number(m.resolveActualHours) || 0
  o.closerId = m.closerId ? Number(m.closerId) : null
  o.closedDate = m.closedDate || ''
  o.testStartDate = m.testStartDate || ''
  o.testDueDate = m.testDueDate || ''
  o.testActualHours = Number(m.testActualHours) || 0
  delete o.resolveEstimatedHours
  delete o.essentialHours
  delete o.testEstimatedHours
  delete o.testEssentialHours
  // 附件：PC 只在选了附件时覆盖 attachmentIds，未选时保留原值
  if (files.length) o.attachmentIds = files.map((x) => x.id).filter(Boolean)
  if (!o.id) delete o.id
  Object.keys(o).forEach((k) => {
    const v = o[k]
    if (v === '' || v === null || (Array.isArray(v) && !v.length)) delete o[k]
  })
  return o
}

export function bugValidate(model: BugModel, descLive: string, descDirty: boolean): string {
  const t = String(model.title || '').trim()
  if (t.length < 2) return '标题至少 2 个字'
  if (t.length > 100) return '标题最多 100 个字'
  if (!model.projectId) return '请选择所属产品'
  const desc = descDirty ? descLive : String(model.description || '')
  if (stripTags(sanitizeRich(desc)).length > 100000) return '描述超过 10 万字'
  return ''
}
