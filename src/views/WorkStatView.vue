<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import BottomSheet from '../components/BottomSheet.vue'
import { exportStatistics, fetchStatDepts, fetchStatistics } from '../api/workreport'
import type { ReportDept } from '../api/workreport'
import { authState } from '../lib/auth'
import { isNetworkError } from '../lib/http'
import { clearNotice, setNetNotice, setNotice } from '../lib/notices'
import { patchViewState, readViewState } from '../lib/viewState'
import { toast } from '../lib/toast'
import { todayStr } from '../lib/time'
import {
  BLANK_WS,
  WS_QUARTERS,
  WS_SORTS,
  fmtWsNum,
  sortWsRows,
  validWs,
  wsDefaults,
  wsExportName,
  wsRange
} from '../features/workreport'
import type { WsCond, WsMode, WsRow } from '../features/workreport'

/* 工作统计：PC 端 9 列表格，手机放不下 → 每人一张卡（右上总时长 + 6 项指标两列三行）。
   PC 的「点表头排序」在卡片形态里没有落点，改成结果卡右上角「排序」弹底部抽屉。
   按月 / 按季度 / 按日期段最终都归一成一对日期，默认值从日志页当前日期派生。 */

const router = useRouter()
const auth = computed(() => authState.auth)
const view0 = readViewState()
const logDate = view0 && view0.date && /^\d{4}-\d{2}-\d{2}$/.test(String(view0.date)) ? String(view0.date) : todayStr()
const logViewDeptId = view0 && typeof view0.viewDeptId === 'string' ? view0.viewDeptId : ''
const bindDeptId = computed(() => (auth.value && auth.value.deptId ? String(auth.value.deptId) : ''))
/* 默认部门：日志页选过的优先，否则回落登录绑定部门——但两者都必须能在已加载的部门列表里
   找到。旧版 renderDeptSelect 就是「列表里没有就落回全部部门」，部门接口挂掉时列表为空，
   这里必须同样停在「全部部门」，不能凭绑定部门硬拼出「部门 88」。 */
const defaultDeptId = computed(() => {
  if (!deptsLoaded.value) return logViewDeptId || ''
  const ids = depts.value.map((d) => d.id)
  if (logViewDeptId && ids.includes(logViewDeptId)) return logViewDeptId
  return bindDeptId.value && ids.includes(bindDeptId.value) ? bindDeptId.value : ''
})

const s = reactive<WsCond>(view0 ? validWs(view0.ws) : { ...BLANK_WS })
const depts = ref<ReportDept[]>([])
const deptsLoaded = ref(false)
const rows = ref<WsRow[]>([])
const phase = ref<'idle' | 'loading' | 'ok' | 'empty' | 'error'>('idle')
const errMsg = ref('')
const sortKey = ref('')
const sortDir = ref<'asc' | 'desc'>('desc')
const sortOpen = ref(false)
const exporting = ref(false)

let seq = 0
let lastKey = ''
let alive = true
let deptsPromise: Promise<void> | null = null

function wsState(): WsCond {
  if (!s.pinned) {
    const d = wsDefaults(logDate)
    s.year = d.year
    s.month = d.month
    s.quarter = d.quarter
    s.from = d.from
    s.to = d.to
    // 与旧版一致：日志页停在哪就跟着哪；没存过则回落登录绑定部门
    s.deptId = defaultDeptId.value
  }
  if (!s.year || !s.month) {
    const d2 = wsDefaults(logDate)
    s.year = d2.year
    s.month = d2.month
  }
  if (!s.quarter) s.quarter = Math.floor((s.month - 1) / 3) + 1
  if (!s.from || !s.to) {
    const d3 = wsDefaults(logDate)
    s.from = d3.from
    s.to = d3.to
  }
  return s
}

function saveCond(): void {
  patchViewState({
    ws: {
      mode: s.mode,
      year: s.year,
      month: s.month,
      quarter: s.quarter,
      from: s.from,
      to: s.to,
      deptId: s.deptId,
      pinned: s.pinned
    }
  })
}

const range = computed(() => wsRange(s))
const key = computed(() => (s.deptId || 'all') + '|' + range.value.startDate + '|' + range.value.endDate)

function wsDeptLabel(id: string): string {
  if (!id) return '全部部门'
  const hit = depts.value.filter((d) => d.id === String(id))[0]
  return hit ? hit.deptName : '部门 ' + id
}

/* 已加载部门列表却不含当前选择（换了账号 / 被收回权限）→ 退回全部部门 */
function validateDept(): void {
  if (deptsLoaded.value && s.deptId && !depts.value.some((d) => d.id === s.deptId)) s.deptId = ''
}

function renderFilterState(): void {
  validateDept()
}

/* 年份范围以当前基准年为中心 ±2（与月度报表同口径） */
const yearOptions = computed(() => {
  const cy = s.year || new Date().getFullYear()
  const out: number[] = []
  for (let y = cy - 2; y <= cy + 2; y++) out.push(y)
  return out
})

const monthOptions = Array.from({ length: 12 }, (_, i) => i + 1)

const sortedRows = computed(() => sortWsRows(rows.value, sortKey.value, sortDir.value))

const sortLabel = computed(() => {
  const hit = sortKey.value ? WS_SORTS.filter((o) => o.key === sortKey.value)[0] : null
  return hit ? hit.label + (sortDir.value === 'asc' ? ' ↑' : ' ↓') : '排序'
})

const countText = computed(() => (phase.value === 'ok' ? rows.value.length : 0))

async function loadDepts(force = false): Promise<void> {
  if (!force && (deptsLoaded.value || deptsPromise)) return deptsPromise || Promise.resolve()
  deptsPromise = (async () => {
    try {
      depts.value = await fetchStatDepts()
      deptsLoaded.value = true
    } catch (e) {
      deptsPromise = null
      if (e instanceof Error && e.message === 'AUTH_EXPIRED') throw e
      // 部门读不到不影响统计本身：下拉里仍有「全部部门」，照常可查
    }
  })()
  return deptsPromise
}

async function query(): Promise<void> {
  if (!auth.value) return
  wsState()
  const rg = wsRange(s)
  if (!rg.startDate || !rg.endDate) {
    phase.value = 'error'
    errMsg.value = '请选择完整的日期区间'
    return
  }
  if (rg.startDate > rg.endDate) {
    phase.value = 'error'
    errMsg.value = '开始日期不能晚于结束日期'
    return
  }
  const my = ++seq
  phase.value = 'loading'
  errMsg.value = ''
  lastKey = ''

  try {
    const list = await fetchStatistics(rg.startDate, rg.endDate, s.deptId)
    if (!alive || my !== seq) return
    rows.value = list
    phase.value = list.length ? 'ok' : 'empty'
    lastKey = key.value
    if (list.length) clearNotice(['ws'])
  } catch (e) {
    if (e instanceof Error && e.message === 'AUTH_EXPIRED') return
    if (!alive || my !== seq) return
    phase.value = 'error'
    errMsg.value = e instanceof Error ? e.message : '统计读取失败'
    if (isNetworkError(e)) {
      /* 旧版这里会挂统一离线条，但它的后台日志预热会在一瞬间读成功并把它撤掉，
         用户看到的就是「没有条 + 页内报错」；Vue 不做后台预热，所以直接不挂，保持同样观感 */
    } else setNotice('ws', 'error', '读取工作统计失败：' + errMsg.value)
  }
}

/* 进入子页：先出骨架 → 补部门 → 条件没变就复用上次结果，变了才重查 */
async function enter(): Promise<void> {
  wsState()
  renderFilterState()
  try {
    await loadDepts()
  } catch (e) {
    if (e instanceof Error && e.message === 'AUTH_EXPIRED') return
  }
  if (!alive) return
  renderFilterState()
  if (lastKey && lastKey === key.value && phase.value === 'ok') return
  void query()
}

/* 控件值已由 onXxxPick 写进状态，别再调 wsState()：那会把刚选的值覆盖回默认 */
function applyUserPick(): void {
  s.pinned = true // 用户手动选过：此后以手动为准，直到日志页换日期/部门
  saveCond()
}

function onYearPick(e: Event): void {
  s.year = Number((e.target as HTMLSelectElement).value)
  applyUserPick()
}

function onMonthPick(e: Event): void {
  s.month = Number((e.target as HTMLSelectElement).value)
  applyUserPick()
}

function onQuarterPick(e: Event): void {
  s.quarter = Number((e.target as HTMLSelectElement).value)
  applyUserPick()
}

function onFromPick(e: Event): void {
  s.from = (e.target as HTMLInputElement).value
  applyUserPick()
}

function onToPick(e: Event): void {
  s.to = (e.target as HTMLInputElement).value
  applyUserPick()
}

function onDeptPick(e: Event): void {
  s.deptId = (e.target as HTMLSelectElement).value
  applyUserPick()
}

/* 查询方式切换：只换控件，不动高度（三种模式筛选卡等高，下方结果不跳） */
function setMode(mode: WsMode): void {
  if (s.mode === mode) return
  s.mode = mode
  renderFilterState()
  saveCond()
}

/* 重置 = 丢弃手动条件，回到「跟随日志页」的默认值，并立即查一次 */
function reset(): void {
  s.pinned = false
  sortKey.value = ''
  sortDir.value = 'desc'
  const d = wsDefaults(logDate)
  s.year = d.year
  s.month = d.month
  s.quarter = d.quarter
  s.from = d.from
  s.to = d.to
  s.deptId = defaultDeptId.value
  saveCond()
  renderFilterState()
  void query()
}

async function doExport(): Promise<void> {
  if (phase.value !== 'ok' || !rows.value.length) {
    toast('请先查询到统计数据再导出')
    return
  }
  const rg = wsRange(s)
  exporting.value = true
  try {
    await exportStatistics(rg.startDate, rg.endDate, s.deptId, wsExportName(new Date()))
  } catch (e) {
    if (e instanceof Error && e.message !== 'AUTH_EXPIRED') {
      if (isNetworkError(e)) setNetNotice(e)
      toast(e.message || '导出失败')
    }
  } finally {
    exporting.value = false
  }
}

function pickSort(k: string): void {
  if (!k) {
    sortKey.value = ''
    sortDir.value = 'desc'
  } else if (sortKey.value === k) {
    sortDir.value = sortDir.value === 'desc' ? 'asc' : 'desc' // 再点同一项反向
  } else {
    sortKey.value = k
    sortDir.value = 'desc'
  }
  sortOpen.value = false
}

const sortItems = computed(() => {
  const list: Array<{ key: string; label: string; unit?: string }> = [{ key: '', label: '默认顺序', unit: '部门 + 姓名' }]
  list.push(...WS_SORTS)
  return list.map((it) => {
    const on = (sortKey.value || '') === it.key
    const arrow = on && it.key ? (sortDir.value === 'asc' ? ' ↑' : ' ↓') : ''
    return { ...it, on, text: it.label + arrow }
  })
})

onMounted(() => {
  void enter()
})

onBeforeUnmount(() => {
  alive = false
  seq++
})


</script>

<template>
  <!-- 与旧版一致挂在 #mainView 下：部分规则写成 `#mainView …`，少了这层会退回默认边距 -->
  <div id="mainView">
    <div id="wsPage">
    <div class="sub-head">
      <button class="sub-back" type="button" aria-label="返回工作管理" @click="router.push({ name: 'home' })">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <div class="sub-title">工作统计</div>
      <span class="sub-pad" aria-hidden="true"></span>
    </div>

    <!-- 查询方式：独立一张轻卡（不是查询条件，是换一种统计方式） -->
    <div class="card ws-segcard">
      <div class="ws-seg" role="group" aria-label="查询方式">
        <button type="button" :aria-pressed="s.mode === 'm' ? 'true' : 'false'" @click="setMode('m')">按月</button>
        <button type="button" :aria-pressed="s.mode === 'q' ? 'true' : 'false'" @click="setMode('q')">按季度</button>
        <button type="button" :aria-pressed="s.mode === 'r' ? 'true' : 'false'" @click="setMode('r')">按日期段</button>
      </div>
    </div>

    <!-- 筛选卡：四种状态高度一致（三套时间控件 + 部门 + 按钮），切换只换内容 -->
    <div class="card ws-filter">
      <div class="ws-row" data-mode="m" :hidden="s.mode !== 'm'">
        <div class="ws-two">
          <label class="ws-pick">
            <span class="picker-val">{{ s.year }} 年</span>
            <span class="picker-arrow" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
            <select class="picker-native" aria-label="选择年份" :value="String(s.year)" @change="onYearPick">
              <option v-for="y in yearOptions" :key="y" :value="y">{{ y }} 年</option>
            </select>
          </label>
          <label class="ws-pick">
            <span class="picker-val">{{ s.month }} 月</span>
            <span class="picker-arrow" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
            <select class="picker-native" aria-label="选择月份" :value="String(s.month)" @change="onMonthPick">
              <option v-for="m in monthOptions" :key="m" :value="m">{{ m }} 月</option>
            </select>
          </label>
        </div>
      </div>
      <div class="ws-row" data-mode="q" :hidden="s.mode !== 'q'">
        <div class="ws-two">
          <label class="ws-pick">
            <span class="picker-val">{{ s.year }} 年</span>
            <span class="picker-arrow" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
            <select class="picker-native" aria-label="选择年份" :value="String(s.year)" @change="onYearPick">
              <option v-for="y in yearOptions" :key="y" :value="y">{{ y }} 年</option>
            </select>
          </label>
          <label class="ws-pick">
            <span class="picker-val">{{ WS_QUARTERS[s.quarter - 1] || '季度' }}</span>
            <span class="picker-arrow" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
            <select class="picker-native" aria-label="选择季度" :value="String(s.quarter)" @change="onQuarterPick">
              <option v-for="(q, i) in WS_QUARTERS" :key="q" :value="i + 1">{{ q }}</option>
            </select>
          </label>
        </div>
      </div>
      <div class="ws-row" data-mode="r" :hidden="s.mode !== 'r'">
        <div class="ws-two">
          <label class="ws-pick">
            <span class="picker-val">{{ s.from }}</span>
            <span class="picker-arrow" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
            <input class="picker-native" type="date" aria-label="开始日期" :value="s.from" @change="onFromPick" />
          </label>
          <span class="ws-til">至</span>
          <label class="ws-pick">
            <span class="picker-val">{{ s.to }}</span>
            <span class="picker-arrow" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
            <input class="picker-native" type="date" aria-label="结束日期" :value="s.to" @change="onToPick" />
          </label>
        </div>
      </div>
      <div class="ws-row">
        <div class="ws-two">
          <label class="ws-pick">
            <span class="picker-val">{{ wsDeptLabel(s.deptId) }}</span>
            <span class="picker-arrow" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" /></svg></span>
            <select class="picker-native" aria-label="选择部门" :value="s.deptId" @change="onDeptPick">
              <option value="">全部部门</option>
              <option v-for="d in depts" :key="d.id" :value="d.id">{{ d.deptName }}</option>
            </select>
          </label>
        </div>
      </div>
      <div class="ws-acts">
        <button class="ws-reset" type="button" @click="reset">重置</button>
        <button class="submit ws-go" type="button" @click="query()">查询</button>
      </div>
    </div>

    <div class="card ws-card">
      <div class="ws-head">
        <div class="ws-count">共 <em>{{ countText }}</em> 人</div>
        <button
          v-if="phase === 'ok' && rows.length > 1"
          class="ws-sort"
          :class="{ on: !!sortKey }"
          type="button"
          @click="sortOpen = true"
        >
          {{ sortLabel }}
        </button>
        <button
          v-if="phase === 'ok' && rows.length"
          class="month-export"
          type="button"
          :disabled="exporting"
          @click="doExport"
        >
          {{ exporting ? '导出中…' : '导出Excel' }}
        </button>
      </div>
      <div class="ws-body">
        <div v-if="phase === 'loading'" class="loading">查询中…</div>

        <div v-else-if="phase === 'error'" class="month-state">
          <div class="ms-ico">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="1.8" /><path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" /></svg>
          </div>
          <p class="ms-title">统计读取失败</p>
          <p class="ms-desc">{{ errMsg || '请稍后重试' }}</p>
          <button class="ms-btn" type="button" @click="query()">重试</button>
        </div>

        <div v-else-if="phase === 'empty' || !rows.length" class="month-state">
          <div class="ms-ico">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16v11H4z" fill="none" stroke="currentColor" stroke-width="1.8" /><path d="M4 11h16" fill="none" stroke="currentColor" stroke-width="1.8" /></svg>
          </div>
          <p class="ms-title">这段时间没有统计数据</p>
          <p class="ms-desc">可能是区间内没有已提交的日志，换个区间或让部门成员补交后再查。</p>
        </div>

        <template v-else>
          <div v-for="(r, i) in sortedRows" :key="i" class="ws-pcard">
            <div class="ws-ph">
              <div class="ws-id">
                <div class="ws-nm">{{ r.employeeName || '未命名' }}</div>
                <div class="ws-dp">{{ r.deptName || '' }}</div>
              </div>
              <div class="ws-tot"><b>{{ fmtWsNum(r.totalWorkHours) }}</b><i>h</i></div>
            </div>
            <div class="ws-mets">
              <div class="ws-met"><span>正常工作日</span><b>{{ fmtWsNum(r.normalWorkdays) }}<u>天</u></b></div>
              <div class="ws-met"><span>上班总天数</span><b>{{ fmtWsNum(r.workDays) }}<u>天</u></b></div>
              <div class="ws-met"><span>请假天数</span><b>{{ fmtWsNum(r.leaveDays) }}<u>天</u></b></div>
              <div class="ws-met"><span>加班天数</span><b>{{ fmtWsNum(r.overtimeDays) }}<u>天</u></b></div>
              <div class="ws-met"><span>平均工作时长</span><b>{{ fmtWsNum(r.averageWorkHours) }}<u>h/天</u></b></div>
              <div class="ws-met"><span>出勤平均</span><b>{{ fmtWsNum(r.attendanceAverageWorkHours) }}<u>h/天</u></b></div>
            </div>
          </div>
        </template>
      </div>
    </div>

    <BottomSheet :open="sortOpen" sheet-id="wsSortMask" title="排序方式" @close="sortOpen = false">
      <div class="ws-sheet-list">
        <button
          v-for="it in sortItems"
          :key="it.key"
          type="button"
          :class="{ on: it.on }"
          @click="pickSort(it.key)"
        >
          {{ it.text }}<em v-if="it.unit">{{ it.unit }}</em>
        </button>
      </div>
    </BottomSheet>
    </div>
  </div>
</template>
