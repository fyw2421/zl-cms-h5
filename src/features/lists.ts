/* 列表壳的配置层：研发三页 + 我的地盘六页共用同一套卡片、筛选与分页。
   这里只放「每个 kind 有哪些字段、用哪张词表」的声明，渲染逻辑在组件里。
   字段口径逐条对齐旧实现与 PC 端实测，别凭直觉加减：
   - 研发页有关键词/模块/指派人，「我的」系列没有（指派给自己无意义）
   - 「我的反馈」的优先级实为处理级别，走 priority 参数但换一套文案
   - 「我的关注」是跨表聚合，8 项字段独占一组，且负责人在另一行 */
export interface ListFeature {
  kind: string
  key: string
  hash: string
  title: string
  api: string
  /** 部门任务的接口要带账号绑定部门 deptId */
  dept?: boolean
  codeLabel: string
  tabs?: Array<[string, string]>
}

export interface Scope {
  kw?: 1
  module?: 1
  approval?: 1
  severity?: 1
  assignee?: 1
  source?: 1
  relation?: 1
  focus?: 1
  status?: 1
  date?: 1
  /** 「我的关注」：负责人独占一行，状态/优先级换成自己那一对 */
  group?: 1
  /** 「我的反馈」：priority 是处理级别 */
  level?: 1
}

export const LIST_FEATURES: ListFeature[] = [
  {
    kind: 'mine-depttask',
    key: 'depttask',
    hash: '#/me/depttask',
    title: '我的部门任务',
    api: '/DeptTask/GetMyTasks',
    dept: true,
    codeLabel: '任务',
    tabs: [
      ['assignee', '指派给我'],
      ['proposer', '由我提出'],
      ['creator', '由我创建'],
      ['completer', '由我完成'],
      ['closer', '由我关闭'],
      ['canceller', '由我取消']
    ]
  },
  { kind: 'mine-focus', key: 'focus', hash: '#/me/focus', title: '我的关注', api: '/Focus/GetMyFocusItems', codeLabel: '单' },
  {
    kind: 'mine-require',
    key: 'require',
    hash: '#/me/require',
    title: '我的需求',
    api: '/ProjectRequirement/GetMyRequirements',
    codeLabel: '需求',
    tabs: [
      ['assignee', '指派给我'],
      ['proposer', '由我提出'],
      ['creator', '由我创建'],
      ['reviewer', '由我评审'],
      ['closer', '由我关闭']
    ]
  },
  {
    kind: 'mine-task',
    key: 'task',
    hash: '#/me/task',
    title: '我的任务',
    api: '/ProjectTask/GetMyTasks',
    codeLabel: '任务',
    tabs: [
      ['assignee', '指派给我'],
      ['proposer', '由我提出'],
      ['creator', '由我创建'],
      ['completer', '由我完成'],
      ['closer', '由我关闭'],
      ['canceller', '由我取消'],
      ['tester', '由我测试']
    ]
  },
  {
    kind: 'mine-bug',
    key: 'bug',
    hash: '#/me/bug',
    title: '我的Bug',
    api: '/ProjectBug/GetMyBugs',
    codeLabel: 'Bug',
    tabs: [
      ['assignee', '指派给我'],
      ['proposer', '由我提出'],
      ['creator', '由我创建'],
      ['solver', '由我解决'],
      ['closer', '由我关闭'],
      ['tester', '由我测试']
    ]
  },
  {
    kind: 'mine-problem',
    key: 'problem',
    hash: '#/me/problem',
    title: '我的反馈',
    api: '/Feedback/GetMyFeedbacks',
    codeLabel: '反馈',
    tabs: [
      ['assignee', '指派给我'],
      ['proposer', '由我提出'],
      ['creator', '由我创建'],
      ['answerer', '由我解答'],
      ['closer', '由我关闭']
    ]
  },
  { kind: 'rd-require', key: 'require', hash: '#/rd/require', title: '需求管理', api: '/ProjectRequirement/GetRequirements', codeLabel: '需求' },
  { kind: 'rd-task', key: 'task', hash: '#/rd/task', title: '任务管理', api: '/ProjectTask/GetTasks', codeLabel: '任务' },
  { kind: 'rd-bug', key: 'bug', hash: '#/rd/bug', title: 'Bug 管理', api: '/ProjectBug/GetBugs', codeLabel: 'Bug' }
]

/* 路由里的 domain 是 rd / me，配置里的 kind 却是 rd-xxx / mine-xxx：
   两处口径不同，换算只此一处，别再各处 `${domain}-${key}` 硬拼
   （曾经就是这么拼的，结果「我的地盘」六页全部查不到配置、静默回首页）。 */
export function kindOf(domain: unknown, key: unknown): string {
  const d = String(domain || '')
  return (d === 'me' ? 'mine-' : d + '-') + String(key || '')
}

export const MF_SCOPE: Record<string, Scope> = {  'rd-require': { kw: 1, module: 1, approval: 1, assignee: 1 },
  'rd-task': { kw: 1, module: 1, assignee: 1 },
  'rd-bug': { kw: 1, module: 1, severity: 1, assignee: 1 },
  'mine-require': { approval: 1 },
  'mine-task': {},
  'mine-bug': {},
  'mine-depttask': {},
  'mine-problem': { level: 1 },
  'mine-focus': { source: 1, relation: 1, focus: 1, status: 1, date: 1, group: 1 }
}

export type Opt = [string, string]

export const MF_STATUS: Record<string, Opt[]> = {
  'rd-require': [['pending', '待处理'], ['completed', '已完成'], ['closed', '已关闭'], ['paused', '已暂停'], ['cancelled', '已取消']],
  'rd-task': [['pending', '待开始'], ['in_progress', '进行中'], ['completed', '已完成'], ['closed', '已关闭'], ['paused', '已暂停'], ['cancelled', '已取消']],
  'rd-bug': [['active', '激活'], ['resolved', '已解决'], ['closed', '已关闭']],
  'mine-require': [['pending', '待开始'], ['in_progress', '进行中'], ['completed', '已完成'], ['cancelled', '已取消'], ['paused', '已暂停'], ['closed', '已关闭']],
  'mine-task': [['pending', '待开始'], ['in_progress', '进行中'], ['completed', '已完成'], ['cancelled', '已取消'], ['paused', '已暂停'], ['closed', '已关闭']],
  'mine-depttask': [['pending', '待开始'], ['in_progress', '进行中'], ['completed', '已完成'], ['cancelled', '已取消'], ['paused', '已暂停'], ['closed', '已关闭']],
  'mine-bug': [['active', '激活'], ['resolved', '已解决'], ['closed', '已关闭']],
  'mine-problem': [['pending', '待处理'], ['processing', '处理中'], ['answered', '已解答'], ['closed', '已关闭']],
  'mine-focus': [['not_started', '未开始'], ['in_progress', '执行中'], ['completed', '已完成'], ['pending_approval', '待审批']]
}

export const MF_PRIO: Opt[] = [['low', '低'], ['medium', '中'], ['high', '高'], ['critical', '紧急']]
export const MF_APPROVAL: Opt[] = [
  ['pending', '待审批'],
  ['reviewing', '审批中'],
  ['approved', '已通过'],
  ['rejected', '已驳回'],
  ['withdrawn', '已撤销'],
  ['none', '无需审批']
]
export const MF_SEVERITY: Opt[] = [['low', '轻微'], ['medium', '一般'], ['high', '严重'], ['critical', '致命']]
export const MF_LEVEL: Opt[] = [
  ['critical', '两天内必处理'],
  ['high', '两周内处理'],
  ['medium', '不限时间'],
  ['low', '可不处理']
]
export const MF_SOURCE: Opt[] = [
  ['ProjectRequirement', '研发需求'],
  ['ProjectTask', '研发任务'],
  ['ProjectBug', '研发Bug'],
  ['ProblemFeedback', '问题反馈'],
  ['DeptTask', '部门任务']
]
export const MF_RELATION: Opt[] = [['proposed', '由我提出'], ['approval', '由我审批']]

/** 「我的关注」聚合视图：详情要走回源表的接口，前缀决定跳哪张表 */
export const FOCUS_SRC_PREFIX: Record<string, string> = {
  ProjectTask: 'pt',
  ProjectRequirement: 'pr',
  ProjectBug: 'pb',
  DeptTask: 'dt'
}

export interface ListFilter {
  keyword: string
  status: string
  priority: string
  moduleId: string
  approvalStatus: string
  severity: string
  assigneeId: string
  sourceType: string
  relationType: string
  focusId: string
  startDate: string
  endDate: string
}

export function mfEmpty(): ListFilter {
  return {
    keyword: '',
    status: '',
    priority: '',
    moduleId: '',
    approvalStatus: '',
    severity: '',
    assigneeId: '',
    sourceType: '',
    relationType: '',
    focusId: '',
    startDate: '',
    endDate: ''
  }
}

/** 条件指纹：任一项变了，回到列表就要重查 */
export function mfKey(kind: string, tab: string, f: ListFilter): string {
  return [
    kind, tab, f.keyword, f.status, f.priority, f.moduleId,
    f.approvalStatus, f.severity, f.assigneeId,
    f.sourceType, f.relationType, f.focusId, f.startDate, f.endDate
  ].join('|')
}

/* 条件 → 接口参数：空值不传，后端按「未筛选」处理。
   状态/优先级是每页都有的两个基础条件（关注页是跨表四档），一律带上；
   其余字段只传这一页真有控件的那几个，避免给后端塞无关参数 */
/* 选择器的 id 一律当数字传给后端（PC 端同口径），但只有「纯数字」才转：
   后端哪天换成 GUID/字符串 id，直接 Number() 会变成 NaN 发过去，
   表现为「筛了没反应」且没有任何报错，最难查。 */
function idParam(v: string): string | number {
  return /^\d+$/.test(v) ? Number(v) : v
}

export function mfParams(kind: string, f: ListFilter): Record<string, string | number> {
  const sc = MF_SCOPE[kind] || {}
  const out: Record<string, string | number> = {}
  const kw = (f.keyword || '').trim()
  if (sc.kw && kw) out.keyword = kw
  if (f.status) out.status = f.status
  if (f.priority) out.priority = f.priority
  if (sc.module && f.moduleId) out.moduleId = idParam(f.moduleId)
  if (sc.approval && f.approvalStatus) out.approvalStatus = f.approvalStatus
  if (sc.severity && f.severity) out.severity = f.severity
  if (sc.assignee && f.assigneeId) out.assigneeId = idParam(f.assigneeId)
  // 关注页的「负责人」同走 assigneeId（PC 实测），只是控件长在另一行
  if (sc.group && f.assigneeId) out.assigneeId = idParam(f.assigneeId)
  if (sc.source && f.sourceType) out.sourceType = f.sourceType
  if (sc.relation && f.relationType) out.relationType = f.relationType
  if (sc.focus && f.focusId) out.focusId = idParam(f.focusId)
  if (sc.date) {
    if (f.startDate) out.startDate = f.startDate
    if (f.endDate) out.endDate = f.endDate
  }
  return out
}

export function mfLabelOf(items: Opt[] | undefined, key: string, fallback: string): string {
  const hit = (items || []).filter((it) => it[0] === key)[0]
  return hit ? hit[1] : fallback
}

export function featureOf(kind: string): ListFeature | null {
  return LIST_FEATURES.filter((f) => f.kind === kind)[0] || null
}

/* 状态与优先级：接口给的是英文 key（completed / resolved / answered …），这里统一翻中文 */
export const MINE_STATUS: Record<string, string> = {
  pending: '待处理',
  todo: '待开始',
  doing: '进行中',
  processing: '处理中',
  in_progress: '进行中',
  testing: '测试中',
  test: '测试中',
  reviewing: '评审中',
  review: '评审中',
  completed: '已完成',
  closed: '已关闭',
  resolved: '已解决',
  answered: '已解答',
  active: '激活',
  paused: '已暂停',
  none: '无需审批',
  cancelled: '已取消',
  canceled: '已取消',
  rejected: '已驳回',
  approved: '已通过',
  draft: '草稿',
  not_started: '未开始',
  pending_approval: '待审批'
}

export const MINE_TONE: Record<string, string> = {
  completed: 'ok',
  resolved: 'ok',
  answered: 'ok',
  approved: 'ok',
  closed: 'mute',
  cancelled: 'mute',
  canceled: 'mute',
  rejected: 'mute',
  draft: 'mute',
  paused: 'mute',
  active: 'wait',
  pending: 'wait',
  todo: 'wait',
  not_started: 'wait',
  pending_approval: 'wait',
  doing: 'run',
  processing: 'run',
  in_progress: 'run',
  testing: 'run',
  test: 'run',
  reviewing: 'run',
  review: 'run'
}

export const MINE_PRIO: Record<string, string> = {
  critical: '紧急',
  urgent: '紧急',
  high: '高',
  medium: '中',
  low: '低',
  none: ''
}

/** 优先级按中文值转档位类名：后端有字符串也有数字，走映射后的中文值比认原始枚举稳 */
export const MINE_PRIO_CLASS: Record<string, string> = { 紧急: 'urgent', 高: 'high', 中: 'mid', 低: 'low' }

/** 列表项：后端字段名在几张表之间不统一，这里按需取用 */
export interface ListItem {
  id?: string | number
  code?: string
  taskCode?: string
  title?: string
  taskTitle?: string
  description?: string
  businessName?: string
  projectName?: string
  sourceName?: string
  typeName?: string
  moduleName?: string
  priority?: string | number
  status?: string
  statusKey?: string
  statusText?: string
  proposerName?: string
  creatorName?: string
  assigneeName?: string
  completerName?: string
  resolverName?: string
  answererName?: string
  createTime?: string
  proposedTime?: string
  sourceId?: string | number
  sourceType?: string
  [k: string]: unknown
}
