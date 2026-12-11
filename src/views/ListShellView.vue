<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FilterBar from '../components/FilterBar.vue'
import ListItemCard from '../components/ListItemCard.vue'
import BottomSheet from '../components/BottomSheet.vue'
import { fetchFocusTree, fetchListPage, fetchModules, fetchPeople } from '../api/lists'
import { clearNetNotice } from '../lib/notices'
import type { Option } from '../api/lists'
import { MF_SCOPE, featureOf, kindOf, mfEmpty, mfParams } from '../features/lists'
import type { ListFeature, ListFilter, ListItem } from '../features/lists'
import { authState } from '../lib/auth'

/* 列表壳：研发三页 + 我的地盘六页共用。差异全在 features/lists.ts 的配置里，
   这里只负责「条件 → 请求 → 卡片列表」这条流水线。 */

const route = useRoute()
const router = useRouter()

const kind = computed(() => kindOf(route.params.domain, route.params.key))
const feature = computed<ListFeature | null>(() => featureOf(kind.value))
const scope = computed(() => MF_SCOPE[kind.value] || {})

const tab = ref('')
const filter = reactive<ListFilter>(mfEmpty())
const rows = ref<ListItem[]>([])
const total = ref(0)
const page = ref(1)
const phase = ref<'idle' | 'loading' | 'more' | 'ok' | 'empty' | 'error'>('idle')
const err = ref('')
/* 请求序号：条件连点、页面切换时只认最后一次的结果，避免旧响应把新列表冲掉 */
let seq = 0

const modules = ref<Option[]>([])
const modulesLoaded = ref(false)
const people = ref<Option[]>([])
const peopleLoaded = ref(false)
const focuses = ref<Option[]>([])
const focusLoaded = ref(false)

const tabOpen = ref(false)
const psOpen = ref(false)
const psKw = ref('')

const title = computed(() => (feature.value ? feature.value.title : ''))
const tabs = computed<Array<[string, string]>>(() => (feature.value && feature.value.tabs) || [])
const canLoadMore = computed(() => rows.value.length > 0 && rows.value.length < total.value)
const hasCond = computed(() => Object.keys(mfParams(kind.value, filter)).length > 0)

const psOptions = computed(() => {
  const kw = psKw.value.trim()
  return kw ? people.value.filter((p) => p.label.indexOf(kw) >= 0) : people.value
})
const psTitle = computed(() => (scope.value.group ? '选择负责人' : '选择指派人'))

/* 模块/人员/焦点都是懒加载：只在这一页真有对应控件时才去取，取不到也不拦列表 */
async function ensureModules(): Promise<void> {
  if (modulesLoaded.value || !scope.value.module) return
  try {
    const list = await fetchModules()
    modules.value = list
    modulesLoaded.value = list.length > 0
  } catch {
    /* 选择器留「全部模块」 */
  }
}
async function ensurePeople(): Promise<void> {
  if (peopleLoaded.value) return
  try {
    const list = await fetchPeople()
    people.value = list
    peopleLoaded.value = list.length > 0
  } catch {
    /* 面板留「人员读取中…」 */
  }
}
async function ensureFocus(): Promise<void> {
  if (focusLoaded.value || !scope.value.group) return
  try {
    const list = await fetchFocusTree()
    focuses.value = list
    focusLoaded.value = list.length > 0
  } catch {
    /* 焦点留「全部焦点」 */
  }
}

function resetState(): void {
  const f = feature.value
  if (!f) return
  tab.value = f.tabs && f.tabs.length ? f.tabs[0][0] : ''
  Object.assign(filter, mfEmpty())
  rows.value = []
  total.value = 0
  page.value = 1
  phase.value = 'idle'
  err.value = ''
  modules.value = []
  modulesLoaded.value = false
  focuses.value = []
  focusLoaded.value = false
}

async function load(reset: boolean): Promise<void> {
  const f = feature.value
  if (!f) return
  const my = ++seq
  if (reset) {
    page.value = 1
    rows.value = []
    total.value = 0
    err.value = ''
  }
  phase.value = reset ? 'loading' : 'more'

  try {
    const r = await fetchListPage(f, {
      page: page.value,
      pageSize: 10,
      tab: tab.value,
      deptId: f.dept ? String(authState.auth?.deptId || '') : '',
      filter
    })
    if (my !== seq) return
    rows.value = reset ? r.list : rows.value.concat(r.list)
    total.value = r.total || rows.value.length
    phase.value = rows.value.length ? 'ok' : 'empty'
    clearNetNotice() // 列表读成功即恢复在线（旧版只在网络类失败时挂统一提示）
  } catch (e) {
    if (my !== seq) return
    const msg = (e as Error).message
    if (msg === 'AUTH_EXPIRED') return
    phase.value = 'error'
    err.value = msg
    /* 网络类不挂统一离线条：旧版那条会被后台日志预热瞬即撤掉，页内错误卡已是完整信息 */
  }
}

function query(): void {
  load(true)
}

function resetFilter(): void {
  Object.assign(filter, mfEmpty())
  load(true)
}

function patch(key: keyof ListFilter, value: string): void {
  filter[key] = value
}

function loadMore(): void {
  if (phase.value === 'loading' || phase.value === 'more') return
  page.value += 1
  load(false)
}

function pickTab(code: string): void {
  tab.value = code
  tabOpen.value = false
  load(true)
}

function pickPerson(id: string): void {
  filter.assigneeId = id
  psOpen.value = false
}

function openAssignee(): void {
  psKw.value = ''
  psOpen.value = true
  ensurePeople()
}

function openItem(payload: { id: string; src: string }): void {
  const f = feature.value
  if (!f) return
  /* 「我的关注」是跨表聚合，详情要带源表：旧版把前缀拼在 id 前面（#/me/focus/pb2012），
     这里照样拼，别再退回 ?src=，否则同一页会存在两种地址 */
  router.push({
    name: 'detail',
    params: {
      domain: String(route.params.domain),
      key: String(route.params.key),
      id: payload.src ? payload.src + payload.id : payload.id
    }
  })
}

function createBug(): void {
  router.push({ name: 'bug-new', params: { domain: String(route.params.domain) } })
}

function goBack(): void {
  router.push({ name: 'home' })
}

/* 换页（kind 变了）就整套重来：换列表要清掉上一页的条件，
   否则「在需求里筛了 high，切到任务还带着」。
   tab 的变更由 pickTab 自己发起重查，这里不再挂 tab 的 watch，避免一次切换查两次 */
watch(
  kind,
  async (k) => {
    if (!featureOf(k)) {
      router.replace({ name: 'home' })
      return
    }
    resetState()
    await Promise.all([ensureModules(), scope.value.group || scope.value.assignee ? ensurePeople() : Promise.resolve(), ensureFocus()])
    if (k === kind.value) load(true)
  },
  { immediate: true }
)
</script>

<template>
  <div v-if="feature" id="minePage">
    <div class="sub-head">
      <button class="sub-back" type="button" aria-label="返回" @click="goBack">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <div class="sub-title">{{ title }}</div>
      <button
        v-if="kind === 'rd-bug'"
        class="sub-act mf-new"
        type="button"
        aria-label="新增Bug"
        @click="createBug"
      >
        ＋
      </button>
      <span v-else class="sub-pad" aria-hidden="true"></span>
    </div>

    <FilterBar
      v-if="MF_SCOPE[kind]"
      :kind="kind"
      :filter="filter"
      :tab="tab"
      :tabs="tabs"
      :modules="modules"
      :modules-loaded="modulesLoaded"
      :people="people"
      :people-loaded="peopleLoaded"
      :focuses="focuses"
      :focus-loaded="focusLoaded"
      @patch="patch"
      @query="query"
      @reset="resetFilter"
      @open-tab="tabOpen = true"
      @open-assignee="openAssignee"
    />

    <div class="card mine-body">
      <div class="mine-count">
        <template v-if="phase === 'loading' && !rows.length">读取中…</template>
        <template v-else-if="phase === 'error'"></template>
        <template v-else>共 <em>{{ total }}</em> 条</template>
      </div>
      <div class="mine-list">
        <ListItemCard v-for="(r, i) in rows" :key="String(r.id ?? i)" :feature="feature" :item="r" @open="openItem" />
      </div>

      <div v-if="phase === 'loading' && !rows.length" class="mine-state">
        <div class="ms-ico">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="4" y="5" width="16" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="1.6" />
            <path d="M8 10h8M8 14h5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
          </svg>
        </div>
        正在读取…
      </div>

      <div v-else-if="phase === 'error'" class="mine-state">
        <div class="ms-ico">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 4.5l8.5 15H3.5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" />
            <path d="M12 10v4M12 16.7v.1" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" />
          </svg>
        </div>
        {{ err || '读取失败' }}
        <span class="ms-ib">点上面的按钮可重试</span>
      </div>

      <div v-else-if="phase === 'empty'" class="mine-state">
        <div class="ms-ico">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="4" y="5" width="16" height="14" rx="3" fill="none" stroke="currentColor" stroke-width="1.6" />
            <path d="M8 10h8M8 14h5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
          </svg>
        </div>
        这一栏暂时是空的
        <span class="ms-ib">
          {{
            hasCond
              ? '放宽上面的条件再查一次'
              : kind === 'rd-bug'
                ? '还没有 Bug，点右上角 ＋ 新增'
                : '换个视图看看'
          }}
        </span>
      </div>

      <div v-if="canLoadMore" class="mi-more">
        <button type="button" :disabled="phase === 'more'" @click="loadMore">
          {{ phase === 'more' ? '加载中…' : '加载更多' }}
        </button>
      </div>
    </div>

    <BottomSheet :open="tabOpen" sheet-id="vsSheet" title="切换视图" @close="tabOpen = false">
      <div class="ws-sheet-list">
        <button v-for="t in tabs" :key="t[0]" type="button" :class="{ on: tab === t[0] }" @click="pickTab(t[0])">
          {{ t[1] }}
        </button>
      </div>
    </BottomSheet>

    <BottomSheet :open="psOpen" sheet-id="psSheet" :title="psTitle" @close="psOpen = false">
      <input v-model="psKw" class="ps-kw" type="search" placeholder="输入姓名搜索" autocomplete="off">
      <div class="ws-sheet-list">
        <button type="button" :class="{ on: !filter.assigneeId }" @click="pickPerson('')">
          全部{{ psTitle.replace('选择', '') }}<em>不筛选</em>
        </button>
        <button
          v-for="p in psOptions"
          :key="p.id"
          type="button"
          :class="{ on: filter.assigneeId === p.id }"
          @click="pickPerson(p.id)"
        >
          {{ p.label }}
        </button>
        <button v-if="!peopleLoaded && !psKw.trim()" type="button" disabled>人员读取中…</button>
        <button v-if="peopleLoaded && psKw.trim() && !psOptions.length" type="button" disabled>没有匹配的人</button>
      </div>
    </BottomSheet>
  </div>
</template>
