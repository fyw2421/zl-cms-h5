import { escapeHtml, richText } from '../lib/html'
import { MINE_PRIO, MINE_STATUS } from './lists'

/* 详情：六个入口共用一套渲染，差异只在字段清单。
   字段写成 [标签, 取值表达式, 格式]，表达式用 | 表示「依次取值，取到非空为止」
   （后端不同表同义字段名不统一），格式 same:xxx 表示「与某字段相同就不显示」。 */
export type Fmt = '' | 'prio' | 'sev' | 'day' | 'status' | 'hour' | 'rich' | 'sol' | string

export interface DetailCfg {
  api: string
  entity: string
  info: Array<[string, string, Fmt?]>
  body: Array<[string, string, Fmt?]>
  flow: Array<[string, string, Fmt?]>
}

export const BUG_SEV_LABEL: Record<string, string> = { low: '轻微', medium: '一般', high: '严重', critical: '致命' }

export const MINE_DETAIL_CFG: Record<string, DetailCfg> = {
  'mine-depttask': {
    api: '/DeptTask/GetTaskById',
    entity: 'DeptTask',
    info: [
      ['所属部门', 'deptName'],
      ['所属业务', 'businessName'],
      ['任务类型', 'taskTypeName|typeName'],
      ['优先级', 'priority', 'prio'],
      ['提出人', 'proposerName'],
      ['负责人', 'assigneeName'],
      ['创建人', 'creatorName', 'same:proposerName'],
      ['截止日期', 'dueDate', 'day'],
      ['承接截止', 'acceptDeadline|acceptEndTime', 'day'],
      ['预计工时', 'estimatedHours', 'hour'],
      ['实际工时', 'actualHours', 'hour']
    ],
    body: [
      ['任务内容', 'description', 'rich'],
      ['完成标准', 'completionStandard', 'rich'],
      ['完成情况', 'remark', 'rich']
    ],
    flow: [
      ['承接时间', 'acceptTime', 'day'],
      ['完成人', 'completerName'],
      ['完成时间', 'completedDate', 'day'],
      ['关闭人', 'closerName'],
      ['关闭时间', 'closedDate', 'day'],
      ['取消人', 'cancellerName']
    ]
  },
  'mine-require': {
    api: '/ProjectRequirement/GetRequirementById',
    entity: 'Requirement',
    info: [
      ['所属产品', 'projectName'],
      ['所属模块', 'moduleName'],
      ['所属焦点', 'focusName'],
      ['优先级', 'priority', 'prio'],
      ['审批状态', 'approvalStatus', 'status'],
      ['提出人', 'proposerName'],
      ['创建人', 'creatorName', 'same:proposerName'],
      ['负责人', 'assigneeName'],
      ['审批人', 'approverName'],
      ['审批时间', 'approvalDate', 'day'],
      ['创建时间', 'createTime', 'day']
    ],
    body: [
      ['需求内容', 'description', 'rich'],
      ['审批意见', 'approvalComment', 'rich']
    ],
    flow: [
      ['关闭人', 'closerName'],
      ['关闭时间', 'closedDate', 'day']
    ]
  },
  'mine-task': {
    api: '/ProjectTask/GetTaskById',
    entity: 'Task',
    info: [
      ['所属产品', 'projectName'],
      ['所属模块', 'moduleName'],
      ['关联需求', 'requirementTitle'],
      ['优先级', 'priority', 'prio'],
      ['提出人', 'proposerName'],
      ['创建人', 'creatorName', 'same:proposerName'],
      ['负责人', 'assigneeName'],
      ['测试人', 'testerName'],
      ['开始日期', 'startDate', 'day'],
      ['截止日期', 'dueDate', 'day'],
      ['完成日期', 'completedDate', 'day'],
      ['预计工时', 'estimatedHours', 'hour'],
      ['实际工时', 'actualHours', 'hour']
    ],
    body: [['任务内容', 'description', 'rich']],
    flow: [
      ['完成人', 'completerName'],
      ['关闭人', 'closerName'],
      ['关闭时间', 'closedDate', 'day'],
      ['取消人', 'cancellerName']
    ]
  },
  'mine-bug': {
    api: '/ProjectBug/GetBugById',
    entity: 'Bug',
    info: [
      ['所属产品', 'projectName'],
      ['所属模块', 'moduleName'],
      ['关联任务', 'taskTitle'],
      ['严重程度', 'severity', 'sev'],
      ['优先级', 'priority', 'prio'],
      ['提出人', 'proposerName'],
      ['创建人', 'creatorName', 'same:proposerName'],
      ['负责人', 'assigneeName'],
      ['测试人', 'testerName'],
      ['开始解决', 'startResolveDate', 'day'],
      ['解决日期', 'resolvedDate', 'day'],
      ['解决工时', 'resolveActualHours', 'hour']
    ],
    body: [
      ['Bug 描述', 'description', 'rich'],
      ['解决方案', 'resolution', 'sol']
    ],
    flow: [
      ['解决人', 'resolverName'],
      ['关闭人', 'closerName'],
      ['关闭时间', 'closedDate', 'day']
    ]
  },
  'mine-problem': {
    api: '/Feedback/GetFeedbackById',
    entity: 'Feedback',
    info: [
      ['所属产品', 'projectName'],
      ['所属模块', 'moduleName'],
      ['优先级', 'priority', 'prio'],
      ['软件', 'softwareName'],
      ['版本', 'softwareVersion'],
      ['访问地址', 'website'],
      ['提出人', 'proposerName'],
      ['创建人', 'creatorName', 'same:proposerName'],
      ['负责人', 'assigneeName'],
      ['解答人', 'answererName'],
      ['提出时间', 'proposedTime', 'day'],
      ['处理时间', 'processTime', 'day']
    ],
    body: [
      ['问题描述', 'description', 'rich'],
      ['解决办法', 'solution', 'sol'],
      ['处理说明', 'processDescription', 'rich']
    ],
    flow: [['关闭人', 'closerName']]
  }
}

const FOCUS_SRC_CFG: Record<string, string> = {
  ProjectTask: 'mine-task',
  ProjectRequirement: 'mine-require',
  ProjectBug: 'mine-bug',
  DeptTask: 'mine-depttask'
}

export function detailCfg(kind: string, src?: string): DetailCfg | null {
  if (kind === 'mine-focus') {
    const mapped = FOCUS_SRC_CFG[String(src || '')]
    return mapped ? MINE_DETAIL_CFG[mapped] : null
  }
  // 研发管理的三条与「我的」共用同一套字段清单，只是列表接口不同
  const alias: Record<string, string> = { 'rd-require': 'mine-require', 'rd-task': 'mine-task', 'rd-bug': 'mine-bug' }
  return MINE_DETAIL_CFG[alias[kind] || kind] || null
}

type Row = Record<string, unknown>

export function mdPick(r: Row, expr: string): unknown {
  const keys = String(expr || '').split('|')
  for (const k of keys) {
    const v = r[k]
    if (v !== null && v !== undefined && v !== '') return v
  }
  return ''
}

export function mineDay(t: unknown): string {
  if (!t) return ''
  const s = String(t)
  return s.length >= 10 ? s.slice(0, 10) : s
}

export function mdFmt(v: unknown, fmt?: Fmt): string {
  if (fmt === 'prio') return MINE_PRIO[String(v)] || String(v)
  if (fmt === 'sev') return BUG_SEV_LABEL[String(v)] || MINE_PRIO[String(v)] || String(v)
  if (fmt === 'day') return mineDay(v)
  if (fmt === 'status') return MINE_STATUS[String(v)] || String(v)
  if (fmt === 'hour') {
    const n = Number(v)
    return !isFinite(n) || n === 0 ? '' : Math.round(n * 100) / 100 + ' 小时'
  }
  return String(v)
}

export interface Kv {
  k: string
  v: string
}

/** 基本信息 / 流转：两列键值，空值与「与某字段相同」的重复项都不出 */
export function kvRows(fields: Array<[string, string, Fmt?]>, r: Row): Kv[] {
  const out: Kv[] = []
  for (const row of fields) {
    const v = mdPick(r, row[1])
    if (v === '') continue
    let fmt = row[2] || ''
    if (fmt.indexOf('same:') === 0) {
      if (String(mdPick(r, fmt.slice(5))) === String(v)) continue
      fmt = ''
    }
    const text = mdFmt(v, fmt)
    if (text === '') continue
    out.push({ k: row[0], v: text })
  }
  return out
}

export interface BodySection {
  title: string
  /** 富文本（已洗过的 HTML），为空表示这一段没内容 */
  html: string
  empty: boolean
}

/* 正文段：sol 存了状态词时按未填写处理（服务端有些不走心）；
   富文本洗完可能只剩空标签，也按未填写处理 */
export function bodySections(fields: Array<[string, string, Fmt?]>, r: Row): BodySection[] {
  return fields.map((row) => {
    let t = String(mdPick(r, row[1]) || '').trim()
    const fmt = row[2] || ''
    if (fmt === 'sol' && /^(resolved|closed|fixed|done|pending|none)$/i.test(t)) t = ''
    if (!t) return { title: row[0], html: '', empty: true }
    if (fmt === 'rich' || fmt === 'sol') {
      const html = richText(t)
      return { title: row[0], html, empty: !html }
    }
    return { title: row[0], html: escapeHtml(t), empty: false }
  })
}

/* 纯只读时才提示去电脑端（已完成/已关闭等不需要再动手的状态不提示） */
export function needPcTip(statusKey: string, statusText: string): boolean {
  const done = /^(completed|closed|cancelled|canceled|resolved|answered|rejected)$/.test(statusKey)
  return !(done || /已完成|已关闭|已取消|已解决|已解答|已驳回/.test(statusText))
}
