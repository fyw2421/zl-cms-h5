<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import ReportLightbox from '../components/ReportLightbox.vue'
import {
  confirmReport,
  exportMonthReport,
  fetchConfirmStatus,
  fetchPerms,
  fetchReportDepts,
  fetchReportImage,
  monthParams,
  revokeReportImage
} from '../api/workreport'
import type { ReportDept } from '../api/workreport'
import { authState } from '../lib/auth'
import { isNetworkError } from '../lib/http'
import { clearNotice, setNetNotice, setNotice } from '../lib/notices'
import { patchViewState, readViewState } from '../lib/viewState'
import { toast } from '../lib/toast'
import { todayStr } from '../lib/time'
import {
  BLANK_MONTH,
  PERM_COOLDOWN_MS,
  SUB_TITLES,
  dateBase,
  defaultMonthDept,
  fmtMonthSize,
  isWideReport,
  monthExportName,
  validMonthView
} from '../features/workreport'
import type { MonthCond, MonthKind } from '../features/workreport'

/* 月度报表：汇总 / 明细同一个页面的两段，切段只换 hash（缓存命中不重查）。
   口径对齐旧实现：默认条件从日志页「当前日期 + 查看部门」派生、手动改过就钉住；
   权限 work:status 决定能否确认/查看未确认报表；确认前会再查一次状态，避免别人已经确认。
   #/work/msum 与 #/work/mdetail 都能进，老链接落到对应段。 */

type Phase = 'idle' | 'loading' | 'ok' | 'empty' | 'blocked' | 'permError' | 'error'
type Perm = 'yes' | 'no' | 'unknown'

interface Cache {
  key: string
  img: string
  status: number | null
  pending: boolean
  meta: { width?: number; height?: number; fileSize?: number; generatedAt?: string } | null
}

const route = useRoute()
const router = useRouter()
const auth = computed(() => authState.auth)
const kind = computed<MonthKind>(() => (String(route.params.kind) === 'mdetail' ? 'detail' : 'summary'))

const view0 = readViewState()
const logDate = view0 && view0.date && /^\d{4}-\d{2}-\d{2}$/.test(String(view0.date)) ? String(view0.date) : todayStr()
const bindDeptId = String((auth.value && auth.value.deptId) || '')
const logViewDeptId = view0 && typeof view0.viewDeptId === 'string' ? view0.viewDeptId : ''

const cond = reactive<MonthCond>(view0 ? validMonthView(view0.monthView) : { ...BLANK_MONTH })
const depts = ref<ReportDept[]>([])
const phase = reactive<Record<MonthKind, Phase>>({ summary: 'idle', detail: 'idle' })
const status = reactive<Record<MonthKind, number | null>>({ summary: null, detail: null })
const err = reactive<Record<MonthKind, string>>({ summary: '', detail: '' })
const caches = reactive<Record<MonthKind, Cache | null>>({ summary: null, detail: null })
const seq = { summary: 0, detail: 0 }

const permState = ref<Perm>('unknown')
let permRetryAt = 0
let permGen = 0
let permInflight: Promise<Perm> | null = null

let alive = true

/* 报表图是整张 PNG，两段（汇总/明细）各缓一张。释放时机只有三个：
   重新查询前、权限判定要丢弃暂存图时、离开页面时——别的地方一 revoke 图就白了 */
function releaseCache(k: MonthKind): void {
  const c = caches[k]
  if (!c) return
  revokeReportImage(c.img)
  caches[k] = null
}

/* ---------- 条件派生与文案 ---------- */

function deptLabel(id: string): string {
  if (!id) return '未选择部门'
  const hit = depts.value.filter((d) => d.id === String(id))[0]
  if (hit) return hit.deptName
  if (auth.value && String(auth.value.deptId) === String(id) && auth.value.deptName) return auth.value.deptName
  return '部门 ' + id
}

/* 非绑定部门的月度报表后端会拒绝：把话说清楚，别只甩一句原始 msg */
function monthErrText(e: unknown, deptId: string): string {
  const msg = e instanceof Error ? e.message : String(e)
  if (!isNetworkError(e) && bindDeptId && String(deptId) !== bindDeptId) {
    return '当前账号只能查看本人绑定部门（' + deptLabel(bindDeptId) + '）的月度报表，「' + deptLabel(deptId) + '」无权限'
  }
  return msg
}

function monthState(): MonthCond {
  if (!cond.pinned) {
    const b = dateBase(logDate)
    cond.year = b.y
    cond.month = b.m
    let want = defaultMonthDept(logViewDeptId, bindDeptId)
    // 报表部门列表与日志的可访问部门不同源：列表已加载且不含该部门时不硬塞
    if (want && depts.value.length && !depts.value.some((d) => d.id === want)) want = ''
    if (want) cond.deptId = want
  }
  // 部门列表变了要校验旧选择是否仍存在，避免拿已无权访问的 id 去查（手动钉住也要校验）
  if (cond.deptId && depts.value.length && !depts.value.some((d) => d.id === cond.deptId)) {
    cond.deptId = bindDeptId && depts.value.some((d) => d.id === bindDeptId) ? bindDeptId : depts.value[0].id
  }
  if (!cond.year || !cond.month) {
    const b2 = dateBase(logDate)
    cond.year = b2.y
    cond.month = b2.m
  }
  if (!cond.deptId) {
    if (bindDeptId) cond.deptId = bindDeptId
    else if (depts.value.length) cond.deptId = depts.value[0].id
  }
  return cond
}

function monthKey(): string {
  return (cond.deptId || '') + '|' + cond.year + '|' + cond.month
}

function saveCond(): void {
  const snapshot: MonthCond = { deptId: cond.deptId, year: cond.year, month: cond.month, pinned: cond.pinned }
  // 存储里两段共用一份条件（旧版 validMonthView 读的时候也合并成一份）
  patchViewState({ monthView: { summary: snapshot, detail: snapshot } })
}

const subline = computed(() => {
  const st = status[kind.value]
  let s = cond.year + '年' + cond.month + '月'
  if (st === 1) s += ' · 已确认'
  else if (st === 0) s += ' · 未确认'
  return s
})

const canConfirm = computed(
  () =>
    permState.value === 'yes' &&
    status[kind.value] === 0 &&
    (phase[kind.value] === 'ok' || phase[kind.value] === 'empty')
)

const curCache = computed(() => caches[kind.value])
const imgSrc = computed(() => (curCache.value && curCache.value.img) || '')
const wide = computed(() => !!curCache.value && isWideReport(curCache.value.meta && curCache.value.meta.width, curCache.value.meta && curCache.value.meta.height))
const footInfo = computed(() => {
  const meta = (curCache.value && curCache.value.meta) || {}
  return (
    '图片信息：' +
    (meta.width && meta.height ? meta.width + '×' + meta.height + ' 像素' : '尺寸未知') +
    (fmtMonthSize(meta.fileSize) ? '，' + fmtMonthSize(meta.fileSize) : '')
  )
})

/* ---------- 部门与权限 ---------- */

let deptsPromise: Promise<boolean> | null = null

function loadDepts(force = false): Promise<boolean> {
  if (!force && deptsPromise) return deptsPromise
  deptsPromise = (async () => {
    try {
      depts.value = await fetchReportDepts()
      clearNotice(['monthDepts'])
      return true
    } catch (e) {
      deptsPromise = null // 允许下次重试
      if (e instanceof Error && e.message === 'AUTH_EXPIRED') throw e
      // state.auth 里没有 deptName，兜底项只能写「我的部门」
      depts.value = bindDeptId ? [{ id: bindDeptId, deptName: '我的部门' }] : []
      setNotice(
        'monthDepts',
        'warn',
        bindDeptId
          ? '部门列表读取失败，暂只显示「我的部门」，年份与月份仍可选。'
          : '部门列表读取失败，且当前账号未绑定部门，请联系管理员。'
      )
      return false
    }
  })()
  return deptsPromise
}

/* 权限三态：yes / no / unknown；失败重试一次 + 30s 冷却 */
async function ensurePerms(force = false): Promise<Perm> {
  if (!auth.value) return 'unknown'
  if (force) {
    permGen++
    permRetryAt = 0
    permState.value = 'unknown'
    permInflight = null
  }
  if (permState.value !== 'unknown') return permState.value
  if (!force && permRetryAt && Date.now() < permRetryAt) return 'unknown'
  if (permInflight) return permInflight

  const gen = permGen
  const p = (async (): Promise<Perm> => {
    for (let i = 0; i < 2; i++) {
      try {
        const list = await fetchPerms()
        if (gen !== permGen) return 'unknown'
        permState.value = list.indexOf('work:status') >= 0 ? 'yes' : 'no'
        permRetryAt = 0
        return permState.value
      } catch (e) {
        if (gen !== permGen) return 'unknown'
        if (e instanceof Error && e.message === 'AUTH_EXPIRED') {
          permState.value = 'unknown'
          throw e
        }
        // 网络错（含超时）在内部吞掉：只置 unknown，不弹全局离线横幅
      }
    }
    if (gen === permGen) {
      permState.value = 'unknown'
      permRetryAt = Date.now() + PERM_COOLDOWN_MS
    }
    return 'unknown'
  })()

  permInflight = p
  const done = (): void => {
    if (permInflight === p) permInflight = null
  }
  p.then(done, done)
  return p
}

/* ---------- 进入与查询 ---------- */

async function enter(): Promise<void> {
  const k = kind.value
  const my = ++seq[k]
  monthState()
  phase[k] = 'loading'
  err[k] = ''
  try {
    await Promise.all([loadDepts(), ensurePerms()])
  } catch (e) {
    if (e instanceof Error && e.message === 'AUTH_EXPIRED') return
  }
  if (!alive || my !== seq[k] || kind.value !== k) return

  monthState()
  const key = monthKey()
  const c = caches[k]
  if (c && c.key === key) {
    status[k] = c.status
    phase[k] = c.pending ? 'permError' : c.img ? 'ok' : 'empty'
    return
  }
  if (!cond.deptId) {
    phase[k] = 'error'
    err[k] = '当前账号未绑定部门，请联系管理员'
    return
  }
  void query()
}

/* 报表读失败：业务错误挂 'month' 槽；网络类不挂统一离线条——旧版那条会被它的后台
   日志预热瞬即撤掉，实际观感就是「页内报错、顶部无条」，这里保持同一结果 */
function notifyMonthError(e: unknown): void {
  if (isNetworkError(e)) return
  setNotice('month', 'error', '读取月度报表失败：' + (e as Error).message)
}

async function query(): Promise<void> {  const k = kind.value
  if (!auth.value) return
  monthState()
  if (!cond.deptId) {
    phase[k] = 'error'
    err[k] = '当前账号未绑定部门，请联系管理员'
    return
  }
  const my = ++seq[k]
  const key = monthKey()
  phase[k] = 'loading'
  err[k] = ''
  /* 旧图先放掉：等新图回来时两张大图并存，低端机的内存峰值就出在这一刻 */
  releaseCache(k)

  let perm: Perm
  try {
    perm = await ensurePerms()
  } catch (e) {
    if (e instanceof Error && e.message === 'AUTH_EXPIRED') return
    perm = 'unknown'
  }
  if (!alive || my !== seq[k] || kind.value !== k) return

  let st: number
  try {
    st = await fetchConfirmStatus(monthParams(cond))
  } catch (e) {
    if (e instanceof Error && e.message === 'AUTH_EXPIRED') return
    if (!alive || my !== seq[k]) return
    phase[k] = 'error'
    err[k] = monthErrText(e, cond.deptId)
    notifyMonthError(e)
    return
  }
  status[k] = st
  if (!alive || my !== seq[k] || kind.value !== k) return

  // 确认状态未知（NaN）时按未确认处理，走保守分支
  if (perm === 'no' && st !== 1) {
    phase[k] = 'blocked'
    return
  }

  try {
    const r = await fetchReportImage(k, monthParams(cond))
    if (!alive || my !== seq[k] || kind.value !== k) {
      /* 被新查询挤掉的响应：图已经解成 blob 了，而它既不入缓存也没人渲染，
         这里不 revoke 就再也没人管——连切月份等于一张张攒在内存里。 */
      revokeReportImage(r.src)
      return
    }
    // 仅「未确认 + 权限未定」才暂存不渲染；已确认的报表人人可看，不该进 pending
    const pending = r.src ? st === 0 && perm === 'unknown' : false
    caches[k] = { key, img: r.src, status: st, pending, meta: r.src ? r.meta : null }
    phase[k] = !r.src ? 'empty' : pending ? 'permError' : 'ok'
    if (r.src) clearNotice(['month'])
  } catch (e) {
    if (e instanceof Error && e.message === 'AUTH_EXPIRED') return
    if (!alive || my !== seq[k]) return
    phase[k] = 'error'
    err[k] = monthErrText(e, cond.deptId)
    notifyMonthError(e)
  }
}

async function retry(): Promise<void> {
  const k = kind.value
  if (phase[k] !== 'permError') {
    void query()
    return
  }
  const my = ++seq[k]
  phase[k] = 'loading'
  let perm: Perm
  try {
    perm = await ensurePerms(true)
  } catch (e) {
    if (e instanceof Error && e.message === 'AUTH_EXPIRED') return
    perm = 'unknown'
  }
  if (!alive || my !== seq[k] || kind.value !== k) return
  const key = monthKey()
  const c = caches[k]
  if (perm === 'yes') {
    if (c && c.key === key && c.img && c.pending) {
      c.pending = false
      phase[k] = 'ok'
      return
    }
    void query()
    return
  }
  if (perm === 'no') {
    // 丢弃暂存的图，转 blocked（避免留一张永不渲染的大图）
    if (c && c.key === key) {
      revokeReportImage(c.img)
      c.img = ''
      c.meta = null
      c.pending = false
    }
    if (status[k] === 1) {
      void query()
      return
    }
    phase[k] = 'blocked'
    return
  }
  phase[k] = 'permError'
}

/* ---------- 分段器与筛选 ---------- */

function switchKind(next: MonthKind): void {
  if (next === kind.value) return
  // replace 而不是 push：分段器是页内开关，不是导航层级，返回键应直接回首页
  void router.replace({ name: 'month', params: { kind: next === 'detail' ? 'mdetail' : 'msum' } })
}

function onFilterChange(): void {
  cond.pinned = true // 用户手动选过：此后以手动为准，直到日志页换日期/换部门
  saveCond()
  if (!cond.deptId) {
    const k = kind.value
    phase[k] = 'error'
    err[k] = '当前账号未绑定部门，请联系管理员'
    return
  }
  void query()
}

function onDeptPick(e: Event): void {
  cond.deptId = (e.target as HTMLSelectElement).value
  onFilterChange()
}

function onYearPick(e: Event): void {
  cond.year = Number((e.target as HTMLSelectElement).value)
  onFilterChange()
}

function onMonthPick(e: Event): void {
  cond.month = Number((e.target as HTMLSelectElement).value)
  onFilterChange()
}

/* ---------- 确认与导出 ---------- */

const confirmOpen = ref(false)
const confirmBusy = ref(false)

const confirmText = computed(
  () =>
    '确认后 ' +
    cond.year +
    '年' +
    cond.month +
    '月「' +
    deptLabel(cond.deptId) +
    '」的考勤报表将对部门成员可见，且不可撤销。'
)

function askConfirm(): void {
  if (permState.value !== 'yes') {
    toast('当前账号没有确认报表的权限')
    return
  }
  confirmOpen.value = true
}

async function doConfirm(): Promise<void> {
  const k = kind.value
  confirmBusy.value = true
  try {
    // 点前复查：别人可能已经确认过
    const chk = await fetchConfirmStatus(monthParams(cond))
    if (chk === 1) {
      status[k] = 1
      confirmOpen.value = false
      toast('该报表已经确认，无需重复确认')
      void query()
      return
    }
    await confirmReport(monthParams(cond))
    status[k] = 1
    confirmOpen.value = false
    toast('报表已确认')
    void query() // 未确认→已确认会解锁图片
  } catch (e) {
    if (e instanceof Error && e.message === 'AUTH_EXPIRED') return
    toast(e instanceof Error ? e.message : '确认失败')
  } finally {
    confirmBusy.value = false
  }
}

const exporting = ref(false)

async function doExport(): Promise<void> {
  const k = kind.value
  if (permState.value === 'no') {
    toast('请先查询有报表数据再继续导出 Excel')
    return
  }
  if (permState.value === 'unknown') {
    toast('权限校验未完成，请稍后重试')
    return
  }
  const c = caches[k]
  if (!c || c.key !== monthKey() || !c.img) {
    toast('请先查询报表')
    return
  }
  exporting.value = true
  try {
    // 与 PC 一致：导出前复查确认状态
    const st = await fetchConfirmStatus(monthParams(cond))
    if (st === 0) {
      toast('该月报表还未确认，无法导出')
      return
    }
    if (st === 1) status[k] = 1
    const safeDept = deptLabel(cond.deptId).replace(/[\\/:*?"<>|]/g, '_')
    await exportMonthReport(k, cond, monthExportName(k, safeDept, cond.year, cond.month))
  } catch (e) {
    if (e instanceof Error && e.message !== 'AUTH_EXPIRED') {
      // 旧版口径：网络类既挂顶部通知条，也弹一次 toast（导出是用户主动动作，需要即时反馈）
      if (isNetworkError(e)) setNetNotice(e)
      toast(e.message || '导出失败')
    }
  } finally {
    exporting.value = false
  }
}

/* ---------- 灯箱 ---------- */

const lbOpen = ref(false)

function openPreview(): void {
  if (!imgSrc.value) return
  lbOpen.value = true
}

const lbFilename = computed(
  () => (SUB_TITLES[kind.value] || '月度报表') + '_' + cond.year + '年' + cond.month + '月.png'
)

/* ---------- 生命周期 ---------- */

onMounted(() => {
  void enter()
})

watch(kind, () => {
  void enter()
})

onBeforeUnmount(() => {
  alive = false
  seq.summary++
  seq.detail++
  /* 离开页面把两张报表图都 revoke：留着只会在下一次进来前白占内存 */
  releaseCache('summary')
  releaseCache('detail')
})

/* 年份候选以当前基准年为中心 ±2（与旧版同口径） */
const yearOptions = computed(() => {
  const cy = cond.year || dateBase(logDate).y
  const out: number[] = []
  for (let y = cy - 2; y <= cy + 2; y++) out.push(y)
  return out
})

const monthOptions = Array.from({ length: 12 }, (_, i) => i + 1)
</script>

<template>
  <!-- #mainView 是旧样式的作用域前缀：`.filters .field` 的 16px 下边距靠
       `#mainView .filters .field{margin-bottom:0}` 才被清掉，少了它筛选卡会高 32px（整行被撑高）。
       日志页也是同样包装，别删。 -->
  <div id="mainView">
    <div id="subPage">
    <div class="sub-head">
      <button class="sub-back" type="button" aria-label="返回工作管理" @click="router.push({ name: 'home' })">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <div class="sub-title">月度报表</div>
      <span class="sub-pad" aria-hidden="true"></span>
    </div>

    <!-- 汇总 / 明细：同一页面的两段，尺寸与色值沿用工作统计页的分段器 -->
    <div class="card ws-segcard">
      <div class="ws-seg" role="group" aria-label="报表类型">
        <button type="button" :aria-pressed="kind === 'summary' ? 'true' : 'false'" @click="switchKind('summary')">汇总</button>
        <button type="button" :aria-pressed="kind === 'detail' ? 'true' : 'false'" @click="switchKind('detail')">明细</button>
      </div>
    </div>

    <div class="card month-filter">
      <div class="filters month-grid">
        <div class="field wide">
          <label class="picker-wrap">
            <span class="picker-val">{{ deptLabel(cond.deptId) }}</span>
            <span class="picker-arrow">
              <svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>
            </span>
            <select class="picker-native" aria-label="选择报表部门" :value="cond.deptId" @change="onDeptPick">
              <option v-if="!depts.length" value="">未绑定部门</option>
              <option v-for="d in depts" :key="d.id" :value="d.id">{{ d.deptName }}</option>
            </select>
          </label>
        </div>
        <div class="field">
          <label class="picker-wrap">
            <span class="picker-val">{{ cond.year }}年</span>
            <span class="picker-arrow">
              <svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>
            </span>
            <select class="picker-native" aria-label="选择年份" :value="String(cond.year)" @change="onYearPick">
              <option v-for="y in yearOptions" :key="y" :value="y">{{ y }}年</option>
            </select>
          </label>
        </div>
        <div class="field">
          <label class="picker-wrap">
            <span class="picker-val">{{ cond.month }}月</span>
            <span class="picker-arrow">
              <svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg>
            </span>
            <select class="picker-native" aria-label="选择月份" :value="String(cond.month)" @change="onMonthPick">
              <option v-for="m in monthOptions" :key="m" :value="m">{{ m }}月</option>
            </select>
          </label>
        </div>
      </div>
      <div class="month-actions">
        <button class="submit" type="button" @click="query()">查询报表</button>
        <button v-if="canConfirm" class="confirm" type="button" @click="askConfirm">确认报表</button>
      </div>
    </div>

    <div class="card month-card">
      <div class="month-head">
        <div class="mh-main">
          <h2>{{ deptLabel(cond.deptId) }}</h2>
          <div class="month-sub">{{ subline }}</div>
        </div>
        <button class="month-export" type="button" :hidden="phase[kind] !== 'ok'" :disabled="exporting" @click="doExport">
          {{ exporting ? '导出中…' : '导出Excel' }}
        </button>
      </div>
      <div class="month-body">
        <div v-if="phase[kind] === 'loading'" class="month-state"><div class="loading">查询中…</div></div>

        <div v-else-if="phase[kind] === 'blocked'" class="month-state">
          <div class="ms-ico">
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="10" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="1.8" /><path d="M8 10V7a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="1.8" /></svg>
          </div>
          <p class="ms-title">该月报表还未确认，无法查看</p>
          <p class="ms-desc">部门管理员确认当月考勤后即可查看。（需要「考勤管理」权限）</p>
          <button class="ms-btn" type="button" @click="retry()">刷新状态</button>
        </div>

        <div v-else-if="phase[kind] === 'permError'" class="month-state">
          <div class="ms-ico">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8" /><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
          </div>
          <p class="ms-title">权限校验失败，请重试</p>
          <p class="ms-desc">{{ imgSrc ? '报表已取回，校验通过后即可直接显示。' : '网络较慢或服务暂时不可用。' }}</p>
          <button class="ms-btn" type="button" @click="retry()">重试</button>
        </div>

        <div v-else-if="phase[kind] === 'empty'" class="month-state">
          <div class="ms-ico">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16v11H4z" fill="none" stroke="currentColor" stroke-width="1.8" /><path d="M4 11h16" fill="none" stroke="currentColor" stroke-width="1.8" /></svg>
          </div>
          <p class="ms-title">没有查询到该月的报表数据</p>
          <p class="ms-desc">换个月份或部门再试，或稍后重新查询。</p>
          <button class="ms-btn" type="button" @click="retry()">重新查询</button>
        </div>

        <div v-else-if="phase[kind] === 'error'" class="month-state">
          <div class="ms-ico">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8" /><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
          </div>
          <p class="ms-title">报表读取失败</p>
          <p class="ms-desc">{{ err[kind] || '请稍后重试' }}</p>
          <button class="ms-btn" type="button" @click="retry()">重试</button>
        </div>

        <div v-else-if="phase[kind] === 'idle'" class="month-state">
          <p class="ms-desc">选择部门与月份后，点「查询报表」查看。</p>
        </div>

        <template v-else>
          <div :class="['month-img-wrap', wide ? 'wide' : 'fit']">
            <img :src="imgSrc" alt="月度报表" @click="openPreview" />
          </div>
          <p class="month-tip">{{ wide ? '左右滑动查看 1–31 日，点图放大' : '点图放大查看' }}</p>
          <div class="month-foot">
            <span>{{ footInfo }}</span>
            <span>{{ curCache && curCache.meta && curCache.meta.generatedAt ? '生成时间 ' + curCache.meta.generatedAt : '' }}</span>
          </div>
        </template>
      </div>
    </div>

    <ReportLightbox
      :open="lbOpen"
      :src="imgSrc"
      :title="SUB_TITLES[kind]"
      :filename="lbFilename"
      @close="lbOpen = false"
    />

    <ConfirmDialog
      :open="confirmOpen"
      title="确认月度报表"
      :text="confirmText"
      ok-label="确认提交"
      :busy="confirmBusy"
      @ok="doConfirm"
      @cancel="confirmOpen = false"
    />
    </div>
  </div>
</template>
