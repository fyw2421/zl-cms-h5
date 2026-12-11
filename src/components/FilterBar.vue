<script setup lang="ts">
import { computed } from 'vue'
import FilterPicker from './FilterPicker.vue'
import { MF_APPROVAL, MF_LEVEL, MF_PRIO, MF_RELATION, MF_SCOPE, MF_SEVERITY, MF_SOURCE, MF_STATUS, mfLabelOf } from '../features/lists'
import type { ListFilter, Opt } from '../features/lists'
import type { Option } from '../api/lists'

/* 搜索条：字段按 kind 显隐（MF_SCOPE 是唯一开关，加字段只改配置）。
   一行一行的排布是刻意的——四行控件同规格（34 高、灰底无描边），
   才读得出一张表单，而不是「输入框 + 一堆按钮」。 */
const props = defineProps<{
  kind: string
  filter: ListFilter
  tab: string
  tabs: Array<[string, string]>
  modules: Option[]
  modulesLoaded: boolean
  people: Option[]
  peopleLoaded: boolean
  focuses: Option[]
  focusLoaded: boolean
}>()

const emit = defineEmits<{
  (e: 'patch', key: keyof ListFilter, value: string): void
  (e: 'query'): void
  (e: 'reset'): void
  (e: 'open-tab'): void
  (e: 'open-assignee'): void
}>()

const scope = computed(() => MF_SCOPE[props.kind] || {})
const statusItems = computed<Opt[]>(() => MF_STATUS[props.kind] || [])
const prioItems = computed<Opt[]>(() => (scope.value.level ? MF_LEVEL : MF_PRIO))

const moduleOpts = computed<Opt[]>(() => props.modules.map((m) => [m.id, m.label]))
const focusOpts = computed<Opt[]>(() => props.focuses.map((m) => [m.id, m.label]))

const tabLabel = computed(() => {
  const hit = props.tabs.filter((t) => t[0] === props.tab)[0] || props.tabs[0]
  return hit ? hit[1] : ''
})

const moduleHit = computed(() => props.modules.filter((m) => m.id === props.filter.moduleId)[0])
const personHit = computed(() => props.people.filter((p) => p.id === props.filter.assigneeId)[0])
const focusHit = computed(() => props.focuses.filter((f) => f.id === props.filter.focusId)[0])

const statusText = computed(() => mfLabelOf(statusItems.value, props.filter.status, '状态'))
const prioText = computed(() => mfLabelOf(prioItems.value, props.filter.priority, scope.value.level ? '处理级别' : '优先级'))
const moduleText = computed(() => (moduleHit.value ? moduleHit.value.label : props.modulesLoaded ? '模块' : '模块读取中…'))
const approvalText = computed(() => mfLabelOf(MF_APPROVAL, props.filter.approvalStatus, '审批状态'))
const severityText = computed(() => mfLabelOf(MF_SEVERITY, props.filter.severity, '严重程度'))
const assigneeText = computed(() => (personHit.value ? personHit.value.label : '指派人'))

const sourceText = computed(() => mfLabelOf(MF_SOURCE, props.filter.sourceType, '来源'))
const relationText = computed(() => mfLabelOf(MF_RELATION, props.filter.relationType, '关联'))
const focusText = computed(() => (focusHit.value ? focusHit.value.label : props.focusLoaded ? '焦点' : '焦点读取中…'))
const ownerText = computed(() => (personHit.value ? personHit.value.label : '负责人'))

function onKeyword(ev: Event): void {
  emit('patch', 'keyword', (ev.target as HTMLInputElement).value)
}
function onDate(ev: Event, key: 'startDate' | 'endDate'): void {
  emit('patch', key, (ev.target as HTMLInputElement).value)
}
</script>

<template>
  <div class="card" id="mineFilter">
    <!-- 视图切换（queryType）：「我的任务」是标题、「指派给我」是当前视图，
         与下面真正的筛选条件形成层级；7 个四字选项塞一排等宽胶囊在 375 以下必被裁字 -->
    <div v-if="tabs.length" class="ws-row">
      <FilterPicker picker text-id="mfViewText" :text="tabLabel" :is-set="true" @click="emit('open-tab')" />
    </div>

    <div v-if="scope.kw" class="ws-row">
      <input
        class="mf-kw"
        type="search"
        placeholder="搜索标题或编号"
        autocomplete="off"
        :value="filter.keyword"
        @input="onKeyword"
      >
    </div>

    <div v-if="!scope.group" class="ws-row">
      <FilterPicker
        :text="statusText"
        :is-set="!!filter.status"
        :value="filter.status"
        :options="statusItems"
        empty-label="全部状态"
        aria="筛选状态"
        @update:value="(v) => emit('patch', 'status', v)"
      />
      <FilterPicker
        :text="prioText"
        :is-set="!!filter.priority"
        :value="filter.priority"
        :options="prioItems"
        :empty-label="scope.level ? '全部处理级别' : '全部优先级'"
        :aria="scope.level ? '筛选处理级别' : '筛选优先级'"
        @update:value="(v) => emit('patch', 'priority', v)"
      />
    </div>

    <div v-if="!scope.group" class="ws-row">
      <FilterPicker
        v-if="scope.module"
        :text="moduleText"
        :is-set="!!moduleHit"
        :value="filter.moduleId"
        :options="moduleOpts"
        :empty-label="modulesLoaded ? '全部模块' : '模块读取中…'"
        aria="筛选模块"
        @update:value="(v) => emit('patch', 'moduleId', v)"
      />
      <FilterPicker
        v-if="scope.approval"
        :text="approvalText"
        :is-set="!!filter.approvalStatus"
        :value="filter.approvalStatus"
        :options="MF_APPROVAL"
        empty-label="全部审批状态"
        aria="筛选审批状态"
        @update:value="(v) => emit('patch', 'approvalStatus', v)"
      />
      <FilterPicker
        v-if="scope.severity"
        :text="severityText"
        :is-set="!!filter.severity"
        :value="filter.severity"
        :options="MF_SEVERITY"
        empty-label="全部严重程度"
        aria="筛选严重程度"
        @update:value="(v) => emit('patch', 'severity', v)"
      />
    </div>

    <div v-if="scope.assignee" class="ws-row">
      <FilterPicker picker :text="assigneeText" :is-set="!!personHit" @click="emit('open-assignee')" />
    </div>

    <!-- 我的关注：与 PC 端 8 项一一对应（来源/关联/焦点/负责人/状态/优先级/起止日期）
         这四行必须留在 #mfFocusGroup 里：旧样式表给它单独一份 gap:14px，
         摊平成 #mineFilter 的直接子元素就会挤成 0 间距（实测差 42px）。 -->
    <div v-if="scope.group" id="mfFocusGroup">
      <div class="ws-row">
        <FilterPicker
          :text="sourceText"
          :is-set="!!filter.sourceType"
          :value="filter.sourceType"
          :options="MF_SOURCE"
          empty-label="全部来源"
          aria="筛选来源类型"
          @update:value="(v) => emit('patch', 'sourceType', v)"
        />
        <FilterPicker
          :text="relationText"
          :is-set="!!filter.relationType"
          :value="filter.relationType"
          :options="MF_RELATION"
          empty-label="全部关联"
          aria="筛选关联方式"
          @update:value="(v) => emit('patch', 'relationType', v)"
        />
      </div>
      <div class="ws-row">
        <FilterPicker
          :text="focusText"
          :is-set="!!focusHit"
          :value="filter.focusId"
          :options="focusOpts"
          :empty-label="focusLoaded ? '全部焦点' : '焦点读取中…'"
          aria="筛选焦点"
          @update:value="(v) => emit('patch', 'focusId', v)"
        />
        <FilterPicker picker :text="ownerText" :is-set="!!personHit" @click="emit('open-assignee')" />
      </div>
      <div class="ws-row">
        <FilterPicker
          :text="statusText"
          :is-set="!!filter.status"
          :value="filter.status"
          :options="statusItems"
          empty-label="全部状态"
          aria="筛选关注状态"
          @update:value="(v) => emit('patch', 'status', v)"
        />
        <FilterPicker
          :text="prioText"
          :is-set="!!filter.priority"
          :value="filter.priority"
          :options="prioItems"
          empty-label="全部优先级"
          aria="筛选关注优先级"
          @update:value="(v) => emit('patch', 'priority', v)"
        />
      </div>
      <!-- 透明 date 盖在灰格上，看得见的是文字 + ⌄，不出现原生日历图标 -->
      <div class="ws-row">
        <div class="ws-two">
          <label class="ws-pick">
            <span class="picker-val" :class="{ 'is-empty': !filter.startDate }">{{ filter.startDate || '开始' }}</span>
            <span class="picker-arrow" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </span>
            <input
              class="picker-native"
              type="date"
              aria-label="开始日期"
              :value="filter.startDate"
              @change="onDate($event, 'startDate')"
            >
          </label>
          <span class="ws-til">至</span>
          <label class="ws-pick">
            <span class="picker-val" :class="{ 'is-empty': !filter.endDate }">{{ filter.endDate || '结束' }}</span>
            <span class="picker-arrow" aria-hidden="true">
              <svg viewBox="0 0 24 24">
                <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </span>
            <input
              class="picker-native"
              type="date"
              aria-label="结束日期"
              :value="filter.endDate"
              @change="onDate($event, 'endDate')"
            >
          </label>
        </div>
      </div>
    </div>

    <div class="ws-acts">
      <button class="ws-reset" type="button" @click="emit('reset')">重置</button>
      <button class="submit ws-go" type="button" @click="emit('query')">查询</button>
    </div>
  </div>
</template>
