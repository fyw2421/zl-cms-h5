<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import LogShotDialog from '../components/LogShotDialog.vue'
import { confirmDeptSubmit, fetchDepts, fetchLogs, saveDeptWorklog, saveWorklog } from '../api/log'
import { resolveDayType } from '../api/dateConfig'
import { STORE_VIEW, authState } from '../lib/auth'
import { isNetworkError } from '../lib/http'
import { clearNetNotice, clearNotice, setNetNotice, setNotice } from '../lib/notices'
import { safeGet } from '../lib/storage'
import { patchViewState } from '../lib/viewState'
import { toast } from '../lib/toast'
import { calcHours, fmtDraftAt, hasOverlap, isFiveStep, snapFive, timeOnly, toMinutes, todayStr } from '../lib/time'
import {
  LOCK_MSG,
  STATUS_LABEL,
  STATUS_ORDER,
  blankForm,
  buildSubmitPayload,
  defaultSlotsFor,
  draftDirty,
  draftKeyFor,
  dropDraft,
  formFromDraft,
  formFromLog,
  hasSubmittedLog,
  isSubmittedFlag,
  pruneLegacyDrafts,
  pruneLogStorage,
  readCache,
  readDraft,
  saveDraft,
  validateForm,
  writeLogCache
} from '../features/log'
import type { LogDept, LogForm, LogRow, WorkStatus } from '../features/log'

/* 日志：我的日志（写）/ 部门日志（读）同页两标签，整片一张纸。
   行为逐条对齐旧单文件：草稿 400ms 防抖、维度切换先落盘、部门提交后全表只读、
   时段 5 分钟倍数、当天结束不晚于当前时间、工时 0 / <7 小时二次确认。 */

const route = useRoute()
const router = useRouter()
const auth = computed(() => authState.auth)
const tab = computed<'mine' | 'dept'>(() => (String(route.params.tab) === 'dept' ? 'dept' : 'mine'))

interface ViewState {
  date?: string | null
  viewDeptId?: string | null
  [k: string]: unknown
}

/* 视图状态只认用户主动选过的日期与查看部门，且跟着登录态走（auth.purgeAuth 会清键） */
function loadViewState(): ViewState | null {
  const raw = safeGet(STORE_VIEW)
  if (!raw) return null
  let v: Record<string, unknown> | null = null
  try {
    v = JSON.parse(raw) as Record<string, unknown>
  } catch {
    return null
  }
  if (!v || typeof v !== 'object') return null
  // 日期必须是合法 YYYY-MM-DD 且不是未来；防手改存储 / 系统时间回拨带来的怪状态
  let d = typeof v.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v.date) ? v.date : null
  if (d && d > todayStr()) d = null
  return {
    ...v,
    date: d,
    viewDeptId: typeof v.viewDeptId === 'string' ? v.viewDeptId : null
  }
}

/* 合并写走 lib/viewState：monthView / ws 这些日志页不维护的字段原样保留，
   别把报表页与统计页的记忆抹掉 */
function saveViewState(): void {
  patchViewState({
    date: date.value,
    tab: tab.value === 'dept' ? 'read' : 'write',
    viewDeptId: viewDeptId.value || ''
  })
}

const view0 = auth.value ? loadViewState() : null
const date = ref(view0 && view0.date ? String(view0.date) : todayStr())
// 与旧版一致：null 表示用户没选过，交给 loadDepts 按绑定部门/全部部门回落
const viewDeptId = ref(view0 && view0.viewDeptId !== null ? String(view0.viewDeptId) : '')

const depts = ref<LogDept[]>([])
const submitDeptId = ref('')
const myLog = ref<LogRow | null>(null)
const myDeptSubmitted = ref<boolean | null>(null)
const myLogLoadedKey = ref('')
const deptLogs = ref<LogRow[]>([])
const deptSubmitted = ref(false)
const deptLogKey = ref('')

const form = reactive<LogForm>(blankForm())
const pendingDraft = ref<{ form: LogForm; at: number } | null>(null)

const busy = ref(false)
const deptBusy = ref(false)
const dimensionLoading = ref(false)
let dimensionSeq = 0

/* 读失败的分流口径与旧版一致：网络类并进顶部统一离线条，业务错误落到各自的槽
   （'my' / 'dept'），两个槽互不覆盖——刷新时可能只坏一边 */
function notifyRead(slot: 'my' | 'dept', e: unknown, prefix: string): void {
  if (isNetworkError(e)) setNetNotice(e)
  else setNotice(slot, 'error', prefix + (e as Error).message)
}

let draftTimer: number | null = null

/* ---------- 派生状态 ---------- */

const boundDeptId = computed(() => (auth.value && auth.value.deptId ? String(auth.value.deptId) : ''))
/** 提交归属部门：优先登录绑定部门，否则用用户选择 */
const submitDept = computed(() => boundDeptId.value || submitDeptId.value)
const myKey = computed(() => date.value + '|' + submitDept.value)
/** 已读到服务端当日记录（缓存回落不算，避免用旧快照覆盖线上） */
const loaded = computed(() => !!submitDept.value && myLogLoadedKey.value === myKey.value)
const locked = computed(() => loaded.value && myDeptSubmitted.value === true)
const hours = computed(() => calcHours(form.workTimeSlots))
const dirty = computed(() => draftDirty(form, myLog.value))
const submitted = computed(() => hasSubmittedLog(myLog.value))
const submitDisabled = computed(() => busy.value || !loaded.value)
const submitText = computed(() =>
  busy.value ? '提交中…' : locked.value ? '日志已锁定' : submitted.value ? '更新日志' : '提交日志'
)
const showState = computed(() => loaded.value)
const stateOk = computed(() => submitted.value && !dirty.value)
const stateText = computed(() => {
  if (!loaded.value) return ''
  if (dirty.value) return submitted.value ? '改动未保存，提交后才会更新线上' : '有未提交的草稿，确认后点「提交日志」'
  return submitted.value ? '今日日志已提交' : '今日日志尚未提交'
})
const hint = computed(() => {
  if (locked.value) return LOCK_MSG + '。'
  if (loaded.value) return ''
  if (!submitDept.value) return '尚未选择提交部门，选择后才能填写并提交。'
  if (myLog.value) return '仅供查看；请联网刷新后再提交。'
  return '正在读取本日已有日志，提交按钮暂不可用；若长时间如此，请刷新重试。'
})
const deptLabel = computed(() => {
  const hit = depts.value.filter((d) => d.id === viewDeptId.value)[0]
  if (hit) return hit.deptName
  return viewDeptId.value ? '部门 ' + viewDeptId.value : '全部部门'
})
const logUserText = computed(() => ((auth.value && auth.value.realName) || '').trim())
const dateHint = computed(() => (date.value ? date.value.slice(5) + ' 的日志' : ''))

const stats = computed(() => {
  const rows = deptLogs.value
  let filled = 0
  let leave = 0
  let sum = 0
  rows.forEach((r) => {
    const hasContent = (r.workContent || '').trim() !== ''
    if (hasContent) filled++
    if (r.workStatus && r.workStatus !== 'normal') leave++
    // 工时只统计已填写正文的人，与「已填写」同一口径
    if (hasContent) {
      const h = Number(r.workHours)
      if (isFinite(h)) sum += h
    }
  })
  return [
    { k: '总人数', v: rows.length },
    { k: '已填写', v: filled },
    { k: '请假', v: leave },
    { k: '已填工时', v: Math.round(sum * 10) / 10 }
  ]
})

const readRows = computed(() => {
  const myId = auth.value ? String(auth.value.userId) : ''
  return deptLogs.value.map((row) => {
    const mine = !!myId && String(row.userId) === myId
    const status: WorkStatus = row.workStatus && STATUS_LABEL[row.workStatus as WorkStatus]
      ? (row.workStatus as WorkStatus)
      : 'normal'
    const content = (row.workContent || '').trim()
    const slots = (row.workTimeSlots || [])
      .map((s) => {
        const a = timeOnly(s.startTime)
        const b = timeOnly(s.endTime)
        if (!a && !b) return ''
        return a + ' - ' + b
      })
      .filter(Boolean)
    const pending = !content
    return {
      name: row.realName || '用户' + (row.userId || ''),
      mine,
      pending,
      status,
      statusLabel: STATUS_LABEL[status],
      cls:
        'log-item' +
        (pending ? ' pending' : mine ? ' mine' : '') +
        (status !== 'normal' && !pending ? ' ' + status : ''),
      slots,
      hoursText: pending ? '—' : row.workHours == null ? '—' : String(row.workHours) + ' 小时',
      contentText: pending ? '未填写工作内容，当日日志尚未提交' : content || '未填写工作内容',
      contentCls: pending ? ' pending' : content ? '' : ' empty'
    }
  })
})

const deptBar = computed(() => {
  if (!viewDeptId.value) return { text: '选择具体部门后可提交当日日志', ok: false }
  if (deptSubmitted.value) return { text: '部门日志已提交', ok: true }
  const total = deptLogs.value.length
  const done = deptLogs.value.filter((r) => (r.workContent || '').trim() !== '').length
  if (total && done >= total) return { text: '已全部填写，可提交', ok: true }
  if (total) return { text: '还有 ' + (total - done) + ' 人未填写', ok: false }
  return { text: '确认全员已填写后再提交', ok: false }
})

/* ---------- 确认弹窗 ---------- */

const confirm = reactive<{
  open: boolean
  title: string
  text: string
  okLabel: string
  danger: boolean
  run: (() => void) | null
}>({ open: false, title: '', text: '', okLabel: '确定', danger: false, run: null })

function askConfirm(title: string, text: string, okLabel: string, danger: boolean, run: () => void): void {
  confirm.title = title
  confirm.text = text
  confirm.okLabel = okLabel
  confirm.danger = danger
  confirm.run = run
  confirm.open = true
}

function confirmOk(): void {
  const run = confirm.run
  confirm.open = false
  confirm.run = null
  if (run) run()
}

function confirmCancel(): void {
  confirm.open = false
  confirm.run = null
}

/* ---------- 草稿 ---------- */

function draftKey(): string {
  return draftKeyFor(auth.value ? String(auth.value.userId || '') : '', date.value, submitDept.value, viewDeptId.value)
}

function snapshotForm(): LogForm {
  return {
    workStatus: form.workStatus,
    workContent: form.workContent,
    workTimeSlots: form.workTimeSlots.map((s) => ({ startTime: s.startTime, endTime: s.endTime }))
  }
}

function applyForm(next: LogForm): void {
  form.workStatus = next.workStatus
  form.workContent = next.workContent
  form.workTimeSlots = next.workTimeSlots.map((s) => ({ startTime: s.startTime, endTime: s.endTime }))
}

function stopDraftTimer(): void {
  if (draftTimer !== null) {
    clearTimeout(draftTimer)
    draftTimer = null
  }
}

/* 与初始空白表单完全一致（「点了一下标签/敲了又删」留下的空壳）没有信息量，
   存下来只会在下次打开时盖住服务端记录；与服务端记录一致同理 */
function persistDraft(): void {
  if (!auth.value) return
  const key = draftKey()
  if (!draftDirty(form, null)) {
    dropDraft(key)
    return
  }
  if (myLog.value && !draftDirty(form, myLog.value)) {
    dropDraft(key)
    return
  }
  saveDraft(key, snapshotForm())
}

function writeDraft(): void {
  if (!auth.value) return
  // 用户开始改表单：先前那条「待取回」的草稿被这次输入取代，不再单独提供
  if (pendingDraft.value) pendingDraft.value = null
  stopDraftTimer()
  draftTimer = window.setTimeout(persistDraft, 400)
}

/* 页面卸载/切后台/离开子页时同步落盘，避免 400ms 防抖未触发就丢草稿 */
function flushDraft(): void {
  if (!auth.value) return
  stopDraftTimer()
  // 维度切换中：只有用户在加载窗口内真正改过表单（相对初始态为脏）才落盘到新维度
  if (dimensionLoading.value) {
    if (draftDirty(form, null)) persistDraft()
    return
  }
  // 已锁定：表单不该再有改动，也不能顺手把解除锁定后可能还要用的旧草稿删掉
  if (locked.value) return
  // 待取回的草稿此刻不在表单里，不能按「表单与服务端一致」把它删掉
  if (pendingDraft.value) return
  if (draftDirty(form, myLog.value)) persistDraft()
  else dropDraft(draftKey())
}

function clearDraft(): void {
  stopDraftTimer()
  dropDraft(draftKey())
  pendingDraft.value = null
}

function loadPendingDraft(): void {
  if (!pendingDraft.value) return
  applyForm(formFromDraft(pendingDraft.value.form))
  pendingDraft.value = null
  stopDraftTimer()
  persistDraft() // 立刻写盘，不等 400ms 防抖（这期间刷新会把草稿丢在旧状态）
  toast('已取回草稿')
}

function dropPendingDraft(): void {
  pendingDraft.value = null
  clearDraft()
  toast('已丢弃草稿，表单为线上内容')
}

/* 表单内容只有三种来源：线上记录 / 本地草稿 / 空白初始态，统一在这里灌 */
function applyMyLogToForm(): void {
  const log = myLog.value
  let draft = readDraft(draftKey())
  pendingDraft.value = null
  if (draft && !draftDirty(draft.form, log)) {
    clearDraft()
    draft = null
  }

  if (draft && log) {
    // 部门日志已提交时表单只读，草稿没有去处：先留在本机等解除锁定，不挂「取回草稿」提示条
    if (!locked.value) pendingDraft.value = { form: draft.form, at: draft.at || 0 }
    applyForm(formFromLog(log))
  } else if (draft) {
    applyForm(formFromDraft(draft.form))
  } else if (log) {
    applyForm(formFromLog(log))
  } else {
    applyForm(blankForm())
  }
}

/* ---------- 读取 ---------- */

async function loadDepts(): Promise<void> {
  try {
    const r = await fetchDepts()
    if (r.list) {
      depts.value = r.list
      clearNotice(['depts', 'net']) // 读成功：网络已恢复，统一离线提示可撤
    } else {
      // 接口通了但没给列表（业务异常）：保留上一次的部门，只说明原因，不算网络故障
      setNotice('depts', 'warn', '部门列表读取异常' + (r.msg ? '：' + r.msg : '') + '，当前显示的可能不是最新部门。')
    }
  } catch (e) {
    const err = e as Error
    if (err.message === 'AUTH_EXPIRED') throw err
    depts.value = []
    if (isNetworkError(e)) setNetNotice(e)
    else setNotice('depts', 'error', '部门列表读取失败：' + err.message + '；未绑定部门的账号暂时无法提交日志，请刷新重试。')
  }
  if (!boundDeptId.value && !submitDeptId.value && depts.value.length) {
    submitDeptId.value = depts.value[0].id
  }
  if (!boundDeptId.value) {
    // 未绑定部门：提交部门必须落在有效项上，否则选不到就没法提交
    if (!submitDeptId.value || !depts.value.some((d) => d.id === submitDeptId.value)) {
      submitDeptId.value = depts.value.length ? depts.value[0].id : ''
    }
  }
  // 查看部门校验：失效就回落绑定部门，再不行回「全部部门」
  const has = (id: string): boolean => !!id && depts.value.some((d) => d.id === id)
  if (has(viewDeptId.value)) {
    /* 保留用户选择 */
  } else if (has(boundDeptId.value)) {
    viewDeptId.value = boundDeptId.value
  } else {
    viewDeptId.value = ''
  }
}

async function loadMyLog(): Promise<{ date: string; deptId: string; rows: LogRow[]; json: string } | null> {
  const myDeptId = submitDept.value
  if (!myDeptId) {
    myLog.value = null
    myDeptSubmitted.value = null // 没有提交部门，部门状态无从谈起，不能显示成「未提交」
    myLogLoadedKey.value = ''
    return null
  }
  // 快照本次请求维度：等待期间用户切了日期/部门，结果只能落到快照对应的键上
  const reqDate = date.value
  const uid = auth.value ? String(auth.value.userId || '') : ''
  const rows = await fetchLogs(reqDate, myDeptId, (first) => {
    /* 首屏一页先顶上：与最终结果同一套取值，只是数据可能还没到齐 */
    if (date.value !== reqDate || submitDept.value !== myDeptId) return
    myLog.value = first.filter((r) => String(r.userId) === uid)[0] || null
    myDeptSubmitted.value = first.some((r) => isSubmittedFlag(r.isDeptSubmit))
    myLogLoadedKey.value = reqDate + '|' + myDeptId
    applyMyLogToForm()
  })
  const json = JSON.stringify(rows) // 部门视图同参数时直接复用，省一次序列化
  writeLogCache({
    date: reqDate,
    deptId: 'mine_' + myDeptId,
    rows,
    json,
    mineOnly: true,
    userId: auth.value ? String(auth.value.userId || '') : ''
  })
  if (date.value !== reqDate || submitDept.value !== myDeptId) return null // 已切换，丢弃迟到结果
  myLog.value = rows.filter((r) => String(r.userId) === uid)[0] || null
  // 同一次响应就带着「该部门当日是否已提交部门日志」（任一行 isDeptSubmit=1）
  myDeptSubmitted.value = rows.some((r) => isSubmittedFlag(r.isDeptSubmit))
  myLogLoadedKey.value = reqDate + '|' + myDeptId
  clearNotice('my')
  applyMyLogToForm()
  return { date: reqDate, deptId: myDeptId, rows, json }
}

/** 部门日志落状态：请求成功与「复用我的日志结果」两条路径共用，避免口径漂移 */
function applyDeptRows(rows: LogRow[], d: string, deptId: string): void {
  deptLogs.value = Array.isArray(rows) ? rows : []
  deptSubmitted.value = !!deptId && rows.some((r) => isSubmittedFlag(r.isDeptSubmit))
  deptLogKey.value = d + '|' + (deptId || 'all')
}

async function loadDeptLogs(): Promise<void> {
  const deptId = viewDeptId.value
  const reqDate = date.value
  let rows: LogRow[]
  try {
    rows = await fetchLogs(reqDate, deptId, (first) => {
      /* 首屏一页先出：统计数字随后台补页涨到整表口径 */
      if (date.value !== reqDate || viewDeptId.value !== deptId) return
      applyDeptRows(first, reqDate, deptId)
    })
    writeLogCache({
      date: reqDate,
      deptId,
      rows,
      mineOnly: false,
      userId: auth.value ? String(auth.value.userId || '') : ''
    })
    clearNetNotice() // 部门日志读成功：恢复在线
    if (date.value !== reqDate || viewDeptId.value !== deptId) return
  } catch (e) {
    const err = e as Error
    if (err.message === 'AUTH_EXPIRED') throw err
    const cached = readCache(reqDate, deptId)
    if (!cached) throw e
    if (date.value !== reqDate || viewDeptId.value !== deptId) return
    rows = cached
    setNetNotice(e) // 走缓存 = 连不上后端，并入统一离线提示
  }
  applyDeptRows(rows, reqDate, deptId)
}

async function refresh(): Promise<void> {
  clearNotice(['my', 'dept'])
  let mine: { date: string; deptId: string; rows: LogRow[]; json: string } | null = null
  try {
    mine = await loadMyLog()
    clearNetNotice() // 我的日志读成功：恢复在线，撤掉统一离线提示
  } catch (e) {
    const err = e as Error
    if (err.message === 'AUTH_EXPIRED') return
    const myDeptId = submitDept.value
    const cached = myDeptId ? readCache(date.value, 'mine_' + myDeptId) : null
    if (cached && auth.value) {
      const uid = String(auth.value.userId || '')
      myLog.value = cached.filter((r) => String(r.userId) === uid)[0] || null
      // 缓存只是本机旧快照，不是「已成功读到服务端」：不写 myLogLoadedKey，提交按钮因此保持置灰
      myLogLoadedKey.value = ''
      myDeptSubmitted.value = null
      applyMyLogToForm()
      pendingDraft.value = null
      setNetNotice(e) // 缓存回落也是「连不上后端」，复用读失败时的原因
    } else {
      // 没缓存又读失败：必须清掉上一天的记录，否则按钮还能提交旧内容
      myLog.value = null
      myLogLoadedKey.value = ''
      myDeptSubmitted.value = null
      applyMyLogToForm()
      notifyRead('my', e, '读取「我的日志」失败：')
    }
  }

  try {
    // 绑定部门账号下 viewDeptId 与提交部门相同：直接复用「我的日志」那次结果，省一次整表请求
    if (mine && mine.date === date.value && mine.deptId === String(viewDeptId.value || '')) {
      writeLogCache({
        date: mine.date,
        deptId: mine.deptId,
        rows: mine.rows,
        json: mine.json,
        mineOnly: false,
        userId: auth.value ? String(auth.value.userId || '') : ''
      })
      applyDeptRows(mine.rows, mine.date, mine.deptId)
    } else {
      await loadDeptLogs()
    }
  } catch (e) {
    const err = e as Error
    if (err.message === 'AUTH_EXPIRED') return
    deptLogs.value = []
    deptSubmitted.value = false
    deptLogKey.value = ''
    notifyRead('dept', e, '读取部门日志失败：')
  }
}

async function bootstrap(): Promise<void> {
  await loadDepts()
  await refresh()
}

/* ---------- 维度切换 ---------- */

function dimensionDone(seq: number): void {
  if (seq === dimensionSeq) dimensionLoading.value = false
}

function onDateChange(ev: Event): void {
  const input = ev.target as HTMLInputElement
  const v = input.value
  if (!v) {
    input.value = date.value
    return
  }
  flushDraft() // 先按旧日期落盘，再切维度
  const seq = ++dimensionSeq
  dimensionLoading.value = true
  date.value = v
  // 换日期等于换维度：先清「已加载」判据，让提交按钮当场置灰，避免把旧内容按新日期提交
  myLogLoadedKey.value = ''
  myLog.value = null
  myDeptSubmitted.value = null
  pendingDraft.value = null
  deptLogKey.value = ''
  deptSubmitted.value = false
  applyForm(blankForm())
  saveViewState()
  refresh().then(
    () => dimensionDone(seq),
    () => dimensionDone(seq)
  )
}

function onDeptChange(ev: Event): void {
  flushDraft() // 未绑部门时草稿键会 fallback 到 viewDeptId，切换前先落盘旧维度
  viewDeptId.value = (ev.target as HTMLSelectElement).value
  saveViewState()
  loadDeptLogs().catch((e) => {
    const err = e as Error
    if (err.message === 'AUTH_EXPIRED') return
    notifyRead('dept', e, '读取部门日志失败：')
  })
}

function onSubmitDeptChange(ev: Event): void {
  flushDraft()
  const seq = ++dimensionSeq
  dimensionLoading.value = true
  submitDeptId.value = (ev.target as HTMLSelectElement).value
  myLogLoadedKey.value = ''
  myLog.value = null
  myDeptSubmitted.value = null
  pendingDraft.value = null
  applyForm(blankForm())
  loadMyLog().then(
    () => dimensionDone(seq),
    (e: Error) => {
      dimensionDone(seq)
      if (e.message === 'AUTH_EXPIRED') return
      notifyRead('my', e, '读取「我的日志」失败：')
    }
  )
}

/* ---------- 表单交互 ---------- */

function pickStatus(status: WorkStatus): void {
  if (locked.value) {
    toast(LOCK_MSG, true)
    return
  }
  setStatus(status)
  writeDraft()
}

/* 状态切换：时段与正文的默认联动与 PC 端一致 */
function setStatus(status: WorkStatus): void {
  form.workStatus = status
  if (status === 'leave') {
    form.workTimeSlots = []
    form.workContent = '请假'
  } else if (status === 'morning_leave') {
    form.workTimeSlots = form.workTimeSlots.filter((s) => (s.endTime || '00:00') > '12:00')
    if (!form.workTimeSlots.length) form.workTimeSlots = defaultSlotsFor('morning_leave')
    form.workContent = '上午请假'
  } else if (status === 'afternoon_leave') {
    form.workTimeSlots = form.workTimeSlots.filter((s) => (s.startTime || '00:00') < '12:00')
    if (!form.workTimeSlots.length) form.workTimeSlots = defaultSlotsFor('afternoon_leave')
    form.workContent = '下午请假'
  } else {
    form.workTimeSlots = defaultSlotsFor('normal')
    if (form.workContent === '请假' || form.workContent === '上午请假' || form.workContent === '下午请假') {
      form.workContent = ''
    }
  }
}

function onContentInput(ev: Event): void {
  const el = ev.target as HTMLTextAreaElement
  if (locked.value) {
    // readOnly 已在模板上设好，这里是粘贴/输入法漏网的兜底
    el.value = form.workContent
    toast(LOCK_MSG, true)
    return
  }
  form.workContent = el.value
  writeDraft()
}

function onContentClick(): void {
  // readOnly 的 textarea 仍能点、能选中复制，但没有 input 事件 —— 用 click 补一声提示
  if (locked.value) toast(LOCK_MSG, true)
}

function onSlotChange(idx: number, key: 'startTime' | 'endTime', ev: Event): void {
  const value = (ev.target as HTMLInputElement).value
  const slot = form.workTimeSlots[idx]
  if (!slot) return

  if (value && !isFiveStep(value)) {
    // 原生 time 选择器按 step=300 只能选 5 分钟倍数，这里是手动键入/粘贴的兜底
    slot[key] = snapFive(value)
    writeDraft()
    toast(value + ' 已按 5 分钟调整为 ' + slot[key])
    return
  }

  slot[key] = value
  writeDraft()

  const a = toMinutes(slot.startTime)
  const b = toMinutes(slot.endTime)
  if (a !== null && b !== null && a >= b) {
    toast('开始时间必须早于结束时间')
    return
  }
  if (hasOverlap(form.workTimeSlots, slot, idx)) {
    toast('时间段不能交叉重复')
  }
}

function removeSlot(idx: number): void {
  if (locked.value) {
    toast(LOCK_MSG, true)
    return
  }
  form.workTimeSlots.splice(idx, 1)
  writeDraft()
}

function addSlot(): void {
  if (locked.value) {
    toast(LOCK_MSG, true)
    return
  }
  const slots = form.workTimeSlots
  const last = slots[slots.length - 1]
  let next = { startTime: '13:30', endTime: '17:30' }
  if (last && last.endTime < '12:00') next = { startTime: '13:30', endTime: '17:30' }
  else if (last && last.endTime < '18:00') next = { startTime: '18:00', endTime: '20:00' }

  if (hasOverlap(slots, next, -1)) {
    // 冲突就不再加：以前提示完仍旧 push，会留下一条交叉时段，直到提交校验才报错
    toast('新增时间段与现有时间段冲突，请手动调整')
    return
  }
  slots.push(next)
  writeDraft()
}

/* ---------- 全屏编辑工作内容 ---------- */

const editorOpen = ref(false)
const editorText = ref('')
const editorArea = ref<HTMLTextAreaElement | null>(null)
let editorSnapshot = ''

function openEditor(): void {
  if (locked.value) {
    toast(LOCK_MSG, true)
    return
  }
  editorSnapshot = form.workContent
  editorText.value = form.workContent
  editorOpen.value = true
  nextTick(() => {
    try {
      editorArea.value?.focus()
    } catch {
      /* 忽略 */
    }
  })
}

function editorDone(): void {
  // 编辑器可能在「部门日志提交 in-flight」期间打开：提交成功后 refresh 会锁定，
  // 此时完成按钮必须像主 textarea 一样按锁定态回滚，否则绕过只读并落草稿
  if (locked.value) {
    editorCancel()
    toast(LOCK_MSG, true)
    return
  }
  form.workContent = editorText.value
  editorOpen.value = false
  writeDraft()
  editorSnapshot = ''
}

/* 取消：放弃本次全屏修改，编辑区 + 主表单 + 草稿三者一起回到进入前快照 */
function editorCancel(): void {
  form.workContent = editorSnapshot
  editorText.value = editorSnapshot
  editorOpen.value = false
  stopDraftTimer()
  // 用快照口径覆盖草稿：编辑期间实时写入的草稿必须回滚；仅状态/时段有修改（内容为空）也要保住
  if (draftDirty(form, myLog.value)) persistDraft()
  else dropDraft(draftKey())
  editorSnapshot = ''
}

function onEditorInput(ev: Event): void {
  const el = ev.target as HTMLTextAreaElement
  if (locked.value) {
    // 锁定发生在编辑器打开之后：输入要回滚，不能改写表单/落草稿
    editorText.value = editorSnapshot
    el.value = editorSnapshot
    toast(LOCK_MSG, true)
    return
  }
  editorText.value = el.value
  form.workContent = el.value
  writeDraft()
}

/* ---------- 提交 ---------- */

async function submitLog(): Promise<void> {
  if (busy.value) return
  if (locked.value) {
    toast(LOCK_MSG, true)
    return
  }

  const err = validateForm(form, date.value)
  if (err) {
    toast(err)
    return
  }

  const h = hours.value
  if (form.workStatus === 'normal' && h <= 0) {
    askConfirm(
      '工时为 0 小时',
      '当前没有有效的工作时间段，提交后工时为 0 小时，会出现在部门日志统计里。\n确定继续提交吗？',
      '仍要提交',
      true,
      () => {
        void postLog()
      }
    )
    return
  }

  /* 服务端规则：状态为「正常上班」时，工作日的工时不得少于 7 小时。
     节假日由服务端判定，所以仍允许继续提交。 */
  if (form.workStatus === 'normal' && h < 7) {
    askConfirm(
      '工时不足 7 小时',
      '当前状态是「正常上班」，工时为 ' + h + ' 小时。\n' +
        '正常工作日提交少于 7 小时，服务端会拒绝（提示「正常工作日您选择的时间段小于7小时」）。\n\n' +
        '建议：把状态改为「上午请假 / 下午请假 / 全天请假」，或把时间段补足 7 小时。\n' +
        '若当天是周末或节假日，可以继续提交。',
      '仍要提交',
      true,
      () => {
        void postLog()
      }
    )
    return
  }

  await postLog()
}

async function postLog(): Promise<void> {
  if (busy.value) return
  if (locked.value) {
    toast(LOCK_MSG, true)
    return
  }

  const myDeptId = (myLog.value && String(myLog.value.deptId || '')) || submitDept.value
  if (!myDeptId) {
    toast('请先选择提交部门')
    return
  }
  const myUserId = (myLog.value && myLog.value.userId) || (auth.value && auth.value.userId) || null

  const payload = buildSubmitPayload(form, date.value, myUserId, myDeptId)
  busy.value = true
  try {
    await saveWorklog(payload)
    clearDraft()
    toast('提交成功')
    await refresh()
  } catch (e) {
    const err = e as Error
    if (err.message !== 'AUTH_EXPIRED') toast(err.message)
  } finally {
    busy.value = false
  }
}

/* ---------- 部门日志：提交与截图 ---------- */

function deptNameOf(id: string): string {
  const hit = depts.value.filter((d) => d.id === String(id))[0]
  if (hit) return hit.deptName
  if (auth.value && auth.value.deptId === String(id) && auth.value.deptName) return auth.value.deptName
  return '部门 ' + id
}

/** 未提交的人的展示名单：超过 3 人只列前三个，后面用「等 N 人」收口 */
function pendingText(names: string[]): string {
  const head = names.slice(0, 3).join('、')
  return names.length > 3 ? head + ' 等 ' + names.length + ' 人' : head
}

function pendingNames(): string[] {
  return readRows.value.filter((r) => r.pending).map((r) => r.name)
}

/* 点提交先在本地判「还有没有人没交」，不等后端拒绝：
   工作日的规则是全员当天都要有日志，缺人这时就能下结论，不必发请求；
   节假日/加班日只要求有一人提交，不按全员拦——否则周末来一两个人上班就永远提交不了。
   日期类型读不到（没权限 / 网络）时不下结论，仍走一次确认，只把名单写进弹窗。 */
async function askSubmitDeptLog(): Promise<void> {
  const deptId = viewDeptId.value
  if (!deptId) {
    toast('请先选择具体部门')
    return
  }
  const pending = pendingNames()
  if (!pending.length) {
    openSubmitConfirm(deptId)
    return
  }
  const dayType = await resolveDayType(date.value)
  if (dayType === 'normal') {
    toast(pending.length + ' 人还没提交日志（' + pendingText(pending) + '），工作日要全员提交后才能提交部门日志')
    return
  }
  if (readRows.value.length - pending.length <= 0) {
    toast('当天还没有人提交日志，部门日志不能提交')
    return
  }
  /* 加班日与「判不出日期类型」的提醒不一样：前者本来就不要求全员，
     写成「会被拒绝」会把人吓回去，白跑一趟部门日志就交不上了 */
  const warn = dayType === 'holiday'
    ? '\n\n注意：' + pending.length + ' 人还没提交日志（' + pendingText(pending) + '）。今天是节假日/加班日，部门里有一人提交即可，确认后继续。'
    : '\n\n注意：' + pending.length + ' 人还没提交日志（' + pendingText(pending) + '）。若当天是工作日，提交会被服务端拒绝。'
  openSubmitConfirm(deptId, warn)
}

function openSubmitConfirm(deptId: string, warn = ''): void {
  askConfirm(
    '提交部门日志',
    '确定提交【' + deptNameOf(deptId) + '】在【' + date.value + '】的部门日志吗？\n提交后该部门当日日志会计入工作情况统计。' + warn,
    '确定提交',
    false,
    () => {
      void submitDeptLog(deptId)
    }
  )
}

async function submitDeptLog(deptId: string): Promise<void> {
  if (deptBusy.value) return
  deptBusy.value = true
  try {
    const msg = await saveDeptWorklog(date.value, deptId)
    toast(msg)
    await refresh()
    // 与旧版一致：提交成功后自动开截图预览（失败不盖掉「提交成功」）
    try {
      await previewShot()
    } catch {
      toast('提交成功，但截图预览失败')
    }
  } catch (e) {
    const err = e as Error
    if (err.message !== 'AUTH_EXPIRED') toast(err.message)
  } finally {
    deptBusy.value = false
  }
}

const shotOpen = ref(false)
let shotBusy = false

async function previewShot(): Promise<void> {
  if (!viewDeptId.value) {
    toast('请先选择具体部门')
    return
  }
  if (shotBusy) return
  // 快照本次门控所用的日期/部门：等待接口期间用户若切换，结果不得配新状态绘制
  const reqDate = date.value
  const reqDept = viewDeptId.value
  shotBusy = true
  try {
    const ok = await confirmDeptSubmit(reqDate, reqDept)
    if (date.value !== reqDate || viewDeptId.value !== reqDept) return
    if (!ok) {
      toast('请先提交部门日志')
      return
    }
    if (!deptLogs.value.length) {
      toast('当日暂无日志记录')
      return
    }
    shotOpen.value = true
  } catch (e) {
    const err = e as Error
    if (err.message === 'AUTH_EXPIRED') return
    // 网络失败 / 403 / 接口异常透传原始错误，不再一律误报「请先提交部门日志」
    toast(err.message || '部门日志预览失败')
  } finally {
    shotBusy = false
  }
}

/* ---------- 路由与生命周期 ---------- */

function pickTab(t: 'mine' | 'dept'): void {
  if (tab.value === t) return
  editorOpen.value = false
  // replace 不新增历史：返回键仍直接回全部功能
  router.replace({ name: 'log', params: { tab: t } })
}

function goHome(): void {
  router.push({ name: 'home' })
}

watch(tab, (t) => {
  saveViewState()
  if (t === 'dept' && auth.value && deptLogKey.value !== date.value + '|' + (viewDeptId.value || 'all')) {
    loadDeptLogs().catch((e) => {
      const err = e as Error
      if (err.message === 'AUTH_EXPIRED') return
      notifyRead('dept', e, '读取部门日志失败：')
    })
  }
})

function onVisibility(): void {
  if (document.visibilityState === 'hidden') flushDraft()
}

onMounted(() => {
  pruneLogStorage('', false) // 启动只回收过期键：近 7 天的缓存必须留着给断网回退用
  pruneLegacyDrafts()
  window.addEventListener('pagehide', flushDraft)
  document.addEventListener('visibilitychange', onVisibility)
  bootstrap().catch((e: Error) => {
    if (e.message === 'AUTH_EXPIRED') return
    if (isNetworkError(e)) setNetNotice(e)
    else setNotice('general', 'error', e.message)
  })
})

onBeforeUnmount(() => {
  flushDraft()
  window.removeEventListener('pagehide', flushDraft)
  document.removeEventListener('visibilitychange', onVisibility)
})
</script>

<template>
  <div id="mainView">
    <div id="paneLog">
      <div class="sub-head">
        <button class="sub-back" type="button" aria-label="返回首页" @click="goHome">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
        <span class="sub-title">{{ logUserText }}</span>
        <span class="sub-date">{{ dateHint }}</span>
      </div>

      <div class="log-sheet">
        <div class="log-tabs" role="tablist">
          <button
            type="button"
            :class="{ on: tab === 'mine' }"
            role="tab"
            :aria-selected="tab === 'mine'"
            @click="pickTab('mine')"
          >
            我的日志
          </button>
          <button
            type="button"
            :class="{ on: tab === 'dept' }"
            role="tab"
            :aria-selected="tab === 'dept'"
            @click="pickTab('dept')"
          >
            部门日志
          </button>
        </div>

        <div class="log-body">

          <!-- ===== 我的日志（写） ===== -->
          <div v-if="tab === 'mine'" id="paneWrite">
            <div class="card write-top">
              <span class="sr-only">{{ date }}</span>
              <div id="filtersBar" class="filters">
                <div class="field">
                  <label class="picker-wrap" for="dateInput">
                    <span id="dateText" class="picker-val">{{ date }}</span>
                    <span class="picker-arrow" aria-hidden="true">
                      <svg viewBox="0 0 24 24">
                        <rect x="3" y="5" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.8" />
                        <path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none" />
                      </svg>
                    </span>
                    <input
                      id="dateInput"
                      class="picker-native"
                      type="date"
                      aria-label="选择日期"
                      :value="date"
                      @change="onDateChange"
                    >
                  </label>
                </div>
                <div class="field">
                  <label class="picker-wrap" for="deptSelect">
                    <span id="deptText" class="picker-val">{{ deptLabel }}</span>
                    <span class="picker-arrow" aria-hidden="true">
                      <svg viewBox="0 0 24 24">
                        <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                      </svg>
                    </span>
                    <select
                      id="deptSelect"
                      class="picker-native"
                      aria-label="选择部门"
                      :value="viewDeptId"
                      @change="onDeptChange"
                    >
                      <option value="">全部部门</option>
                      <option v-for="d in depts" :key="d.id" :value="d.id">{{ d.deptName }}</option>
                    </select>
                  </label>
                </div>
              </div>

              <div v-if="!boundDeptId" id="submitDeptField" class="field">
                <label for="submitDeptSelect">提交部门</label>
                <select
                  id="submitDeptSelect"
                  class="select"
                  :value="submitDeptId"
                  @change="onSubmitDeptChange"
                >
                  <option v-for="d in depts" :key="d.id" :value="d.id">{{ d.deptName }}</option>
                </select>
                <p class="hint">当前账号未绑定固定部门，请选择本次日志归属的部门。</p>
              </div>
            </div>

            <div class="card write-form">
              <!-- 已提交日志的未提交修改：刷新/切换后表单回到线上内容，草稿留在这里等用户决定 -->
              <div v-if="pendingDraft" id="draftBar">
                <span id="draftBarText">检测到 {{ fmtDraftAt(pendingDraft?.at) }} 保存的草稿</span>
                <span class="draft-actions">
                  <button type="button" class="primary" @click="loadPendingDraft">取回草稿</button>
                  <button type="button" @click="dropPendingDraft">丢弃</button>
                </span>
              </div>

              <div class="field">
                <label>工作状态</label>
                <div id="statusSeg" class="seg">
                  <button
                    v-for="item in STATUS_ORDER"
                    :key="item[0]"
                    type="button"
                    :data-status="item[0]"
                    :aria-pressed="form.workStatus === item[0]"
                    @click="pickStatus(item[0])"
                  >
                    {{ item[1] }}
                  </button>
                </div>
              </div>

              <div class="field">
                <label for="workContent">工作内容</label>
                <div class="content-wrap">
                  <textarea
                    id="workContent"
                    class="textarea"
                    placeholder="填写当天完成的工作内容"
                    aria-label="工作内容"
                    :readonly="locked"
                    :value="form.workContent"
                    @input="onContentInput"
                    @click="onContentClick"
                  ></textarea>
                  <button id="expandBtn" class="expand-btn" type="button" aria-label="展开全屏编辑" @click="openEditor">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M4 9V4h5M20 15v5h-5M15 4h5v5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                    </svg>
                  </button>
                </div>
              </div>

              <div class="field field-hours">
                <div class="field-head">
                  <span class="field-label">工作时间段</span>
                  <span class="hours-inline">（共<span id="hoursValue" class="v">{{ hours }}</span>小时）</span>
                  <button id="addSlotBtn" class="add-slot" type="button" @click="addSlot">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" />
                    </svg>
                    添加
                  </button>
                </div>
                <div id="slotList" class="slots">
                  <p v-if="!form.workTimeSlots.length" class="hint">暂无时间段（请假状态下不需要填写）</p>
                  <template v-else>
                    <div
                      v-for="(slot, idx) in form.workTimeSlots"
                      :key="idx"
                      :class="locked ? 'slot-ro' : 'slot'"
                      @click="locked && onContentClick()"
                    >
                      <template v-if="locked">
                        <div class="slot-ro-t">{{ timeOnly(slot.startTime) || '--:--' }}</div>
                        <span class="dash">至</span>
                        <div class="slot-ro-t">{{ timeOnly(slot.endTime) || '--:--' }}</div>
                      </template>
                      <template v-else>
                        <input
                          class="input"
                          type="time"
                          step="300"
                          aria-label="开始时间"
                          :value="slot.startTime"
                          @change="onSlotChange(idx, 'startTime', $event)"
                        >
                        <span class="dash">至</span>
                        <input
                          class="input"
                          type="time"
                          step="300"
                          aria-label="结束时间"
                          :value="slot.endTime"
                          @change="onSlotChange(idx, 'endTime', $event)"
                        >
                        <button class="icon-btn" type="button" aria-label="删除该时间段" @click="removeSlot(idx)">
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13" stroke="currentColor" stroke-width="1.6" fill="none" stroke-linejoin="round" />
                          </svg>
                        </button>
                      </template>
                    </div>
                  </template>
                </div>
              </div>
            </div>

            <div id="writeActionBar">
              <div v-if="showState" id="writeState">
                <span class="state-line" :class="{ ok: stateOk }">
                  {{ stateText }}
                  <template v-if="myDeptSubmitted !== null">
                    <span class="sep">｜</span>
                    <span class="dept-seg" :class="myDeptSubmitted ? 'ok' : 'no'">
                      {{ myDeptSubmitted ? '部门日志已提交' : '部门日志未提交' }}
                    </span>
                  </template>
                </span>
              </div>
              <button id="submitBtn" class="submit" type="button" :disabled="submitDisabled" @click="submitLog">
                {{ submitText }}
              </button>
              <p v-if="hint" id="submitHint" class="hint">{{ hint }}</p>
            </div>
          </div>

          <!-- ===== 部门日志（读） ===== -->
          <div v-else id="paneRead">
            <div class="card read-top">
              <div class="read-head">
                <div id="filtersBar" class="filters">
                  <div class="field">
                    <label class="picker-wrap" for="dateInput">
                      <span id="dateText" class="picker-val">{{ date }}</span>
                      <span class="picker-arrow" aria-hidden="true">
                        <svg viewBox="0 0 24 24">
                          <rect x="3" y="5" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.8" />
                          <path d="M3 10h18M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none" />
                        </svg>
                      </span>
                      <input
                        id="dateInput"
                        class="picker-native"
                        type="date"
                        aria-label="选择日期"
                        :value="date"
                        @change="onDateChange"
                      >
                    </label>
                  </div>
                  <div class="field">
                    <label class="picker-wrap" for="deptSelect">
                      <span id="deptText" class="picker-val">{{ deptLabel }}</span>
                      <span class="picker-arrow" aria-hidden="true">
                        <svg viewBox="0 0 24 24">
                          <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                        </svg>
                      </span>
                      <select
                        id="deptSelect"
                        class="picker-native"
                        aria-label="选择部门"
                        :value="viewDeptId"
                        @change="onDeptChange"
                      >
                        <option value="">全部部门</option>
                        <option v-for="d in depts" :key="d.id" :value="d.id">{{ d.deptName }}</option>
                      </select>
                    </label>
                  </div>
                </div>
                <div id="deptStats" class="stats">
                  <div v-for="s in stats" :key="s.k" class="stat">
                    <span class="k">{{ s.k }}</span><span class="v">{{ s.v }}</span>
                  </div>
                </div>
              </div>
            </div>

            <div class="card read-list-card">
              <div id="readContent">
                <div v-if="!deptLogs.length" class="empty">当日暂无日志记录</div>
                <div v-else class="log-list">
                  <div v-for="(r, i) in readRows" :key="i" :class="r.cls">
                    <div class="log-head">
                      <span class="nm">{{ r.name }}</span>
                      <span v-if="r.mine" class="badge">我</span>
                      <span v-if="r.pending" class="chip danger">未提交</span>
                      <span v-else class="chip" :class="r.status">{{ r.statusLabel }}</span>
                    </div>
                    <div class="log-meta">
                      <span v-if="r.slots.length" class="log-slots">
                        <span v-for="(s, si) in r.slots" :key="si">{{ s }}</span>
                      </span>
                      <span class="hours" :class="{ pending: r.pending }">{{ r.hoursText }}</span>
                    </div>
                    <div class="log-content" :class="r.contentCls">{{ r.contentText }}</div>
                  </div>
                </div>
              </div>
            </div>

            <div id="deptActionBar">
              <div id="deptState">
                <span class="dept-state" :class="{ ok: deptBar.ok }">{{ deptBar.text }}</span>
              </div>
              <div v-if="viewDeptId" id="deptBarInner">
                <div class="bar">
                  <button v-if="deptSubmitted" class="submit" type="button" @click="previewShot">预览截图</button>
                  <button v-else class="submit" type="button" :disabled="deptBusy" @click="askSubmitDeptLog">
                    {{ deptBusy ? '提交中…' : '提交部门日志' }}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 工作内容全屏编辑：独立一层，避开主表单的只读态与草稿条 -->
    <div
      id="editorOverlay"
      class="editor-overlay"
      :class="{ show: editorOpen }"
      role="dialog"
      aria-modal="true"
      aria-label="编辑工作内容"
    >
      <div class="editor-head">
        <button class="editor-cancel" type="button" @click="editorCancel">取消</button>
        <h2>编辑工作内容</h2>
        <button class="editor-done" type="button" @click="editorDone">完成</button>
      </div>
      <textarea
        id="editorArea"
        ref="editorArea"
        class="editor-area"
        placeholder="填写当天完成的工作内容"
        aria-label="工作内容"
        :value="editorText"
        @input="onEditorInput"
      ></textarea>
      <div class="editor-foot">
        <span>内容自动保存为草稿</span><span>{{ editorText.length }} 字</span>
      </div>
    </div>

    <ConfirmDialog
      :open="confirm.open"
      :title="confirm.title"
      :text="confirm.text"
      :ok-label="confirm.okLabel"
      :danger="confirm.danger"
      @ok="confirmOk"
      @cancel="confirmCancel"
    />

    <LogShotDialog
      :open="shotOpen"
      :rows="deptLogs"
      :dept-name="deptNameOf(viewDeptId)"
      :date="date"
      @close="shotOpen = false"
    />
  </div>
</template>
