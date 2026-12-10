<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FormSelect from '../components/FormSelect.vue'
import FormDateTime from '../components/FormDateTime.vue'
import FormNumber from '../components/FormNumber.vue'
import { fetchBugById, fetchFocusOptions, fetchModuleOptions, fetchProjects, fetchTaskOptions, saveBugForm } from '../api/bug'
import { fetchPeople } from '../api/lists'
import type { OptPair } from '../api/bug'
import { BUG_PRIO_ITEMS, BUG_RES_ITEMS, BUG_SEV_ITEMS, BUG_STATUS_ITEMS, bugBlankModel, bugPayload, bugValidate } from '../features/bug'
import type { BugModel } from '../features/bug'
import { sanitizeRich } from '../lib/html'
import { MINE_STATUS } from '../features/lists'
import { authState } from '../lib/auth'
import { toast } from '../lib/toast'

/* Bug 新增 / 编辑：字段与校验照旧实现搬，排版仍是「几张小卡」。
   描述这一版只有宽编辑区（工具栏/全屏/附件/草稿在下一个切片），
   但写回服务端的内容已经过白名单，不会把 script 之类存进库。 */

const route = useRoute()
const router = useRouter()

const kind = computed(() => (String(route.params.domain) === 'me' ? 'mine-bug' : 'rd-bug'))
const mode = computed<'new' | 'edit'>(() => (route.params.id ? 'edit' : 'new'))
const id = computed(() => String(route.params.id || ''))

const model = ref<BugModel | null>(null)
const phase = ref<'loading' | 'ok' | 'error'>('loading')
const err = ref('')
const busy = ref(false)
const descLive = ref('')
const descDirty = ref(false)
const titleErr = ref(false)

const projects = ref<OptPair[]>([])
const focusOpts = ref<OptPair[]>([])
const people = ref<OptPair[]>([])
const modules = ref<OptPair[]>([])
const tasks = ref<OptPair[]>([])
const projectsLoaded = ref(false)
const focusLoaded = ref(false)
const peopleLoaded = ref(false)

const descEl = ref<HTMLDivElement | null>(null)
const openFolds = reactive<Record<string, boolean>>({})

const title = computed(() => (mode.value === 'new' ? '新增Bug' : '编辑Bug'))
const titleLen = computed(() => Array.from(String(model.value?.title || '')).length)

/* ID 改了名字要跟着换，否则整条克隆提交会出现「新 ID + 旧名称」。
   旧实现只覆盖前 7 个，解决人/关闭人漏了（改了人仍提交旧姓名），这里一并补上 */
const NAME_MAP: Record<string, keyof BugModel> = {
  projectId: 'projectName',
  projectModuleId: 'moduleName',
  focusId: 'focusName',
  taskId: 'taskTitle',
  proposerId: 'proposerName',
  assigneeId: 'assigneeName',
  testerId: 'testerName',
  resolverId: 'resolverName',
  closerId: 'closerName'
}

function onPick(key: string, labelText: string): void {
  const m = model.value
  if (!m) return
  const nameKey = NAME_MAP[key]
  if (!nameKey) return
  if (!labelText) {
    m[nameKey] = ''
    return
  }
  let t = labelText
  // 任务标签是「编号 - 标题」，名字字段只存标题
  if (key === 'taskId') {
    const cut = t.indexOf(' - ')
    if (cut > 0) t = t.slice(cut + 3)
  }
  m[nameKey] = t.replace(/^[\s\u3000]+/, '').trim()
}

async function ensureGlobal(): Promise<void> {
  if (!projectsLoaded.value) {
    try {
      projects.value = await fetchProjects()
      projectsLoaded.value = true
    } catch {
      /* 选择器留「产品读取中…」 */
    }
  }
  if (!focusLoaded.value) {
    try {
      focusOpts.value = await fetchFocusOptions()
      focusLoaded.value = true
    } catch {
      /* 留「焦点读取中…」 */
    }
  }
  if (!peopleLoaded.value) {
    try {
      // 人员候选与列表筛选同源（/User/GetUsers 全量），这里只换成 [id, 姓名] 的元组形式
      people.value = (await fetchPeople()).map((o) => [o.id, o.label] as OptPair)
      peopleLoaded.value = true
    } catch {
      /* 人员读不到时下拉为空，保存仍可用（ID 走原值） */
    }
  }
}

async function ensureProjectDeps(pid: string | number | null): Promise<void> {
  if (!pid) {
    modules.value = []
    tasks.value = []
    return
  }
  const [mods, tks] = await Promise.all([
    fetchModuleOptions(pid).catch(() => [] as OptPair[]),
    fetchTaskOptions(pid).catch(() => [] as OptPair[])
  ])
  modules.value = mods
  tasks.value = tks
}

async function onProjectChange(v: string | number | null): Promise<void> {
  const m = model.value
  if (!m) return
  m.projectId = v === null || v === '' ? null : Number(v)
  // 换产品：模块与任务属于旧产品，必须一起清掉，否则会提交「新产品 + 旧模块」
  m.projectModuleId = null
  m.moduleName = ''
  m.taskId = null
  m.taskTitle = ''
  await ensureProjectDeps(m.projectId)
}

function onDescInput(): void {
  if (!descEl.value) return
  descLive.value = descEl.value.innerHTML
  descDirty.value = true
}

function toggleFold(k: string): void {
  openFolds[k] = !openFolds[k]
}

async function load(): Promise<void> {
  phase.value = 'loading'
  err.value = ''
  descDirty.value = false
  openFolds['flow'] = false
  openFolds['test'] = false
  try {
    let m: BugModel
    if (mode.value === 'edit') {
      m = await fetchBugById(id.value)
    } else {
      m = bugBlankModel(authState.auth?.userId)
    }
    model.value = m
    descLive.value = ''
    await ensureGlobal()
    await ensureProjectDeps(m.projectId)
    phase.value = 'ok'
    await nextTick()
    if (descEl.value) descEl.value.innerHTML = sanitizeRich(m.description || '')
    if (mode.value === 'new') descEl.value?.focus()
  } catch (e) {
    const msg = (e as Error).message
    if (msg === 'AUTH_EXPIRED') return
    phase.value = 'error'
    err.value = msg
  }
}

async function save(): Promise<void> {
  const m = model.value
  if (!m || busy.value) return
  const msg = bugValidate(m, descLive.value, descDirty.value)
  if (msg) {
    titleErr.value = String(m.title || '').trim().length < 2
    toast(msg)
    return
  }
  titleErr.value = false
  busy.value = true
  try {
    const newId = await saveBugForm(m, bugPayload({ model: m, descLive: descLive.value, descDirty: descDirty.value }))
    toast('已保存')
    if (newId) {
      router.replace({ name: 'detail', params: { domain: route.params.domain, key: 'bug', id: String(newId) } })
    } else {
      router.replace({ name: 'list', params: { domain: route.params.domain, key: 'bug' } })
    }
  } catch (e) {
    const msg2 = (e as Error).message
    if (msg2 === 'AUTH_EXPIRED') return
    toast(msg2 || '保存失败')
  } finally {
    busy.value = false
  }
}

function cancel(): void {
  if (mode.value === 'edit') {
    router.replace({ name: 'detail', params: { domain: route.params.domain, key: 'bug', id: id.value } })
  } else {
    router.replace({ name: 'list', params: { domain: route.params.domain, key: 'bug' } })
  }
}

onMounted(load)
watch([kind, mode, id], () => load())
</script>

<template>
  <div id="mineForm">
    <div class="sub-head">
      <button class="sub-back" type="button" aria-label="返回" @click="cancel">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <div class="sub-title">{{ title }}</div>
      <span class="sub-pad" aria-hidden="true"></span>
    </div>

    <div v-if="phase === 'loading'" class="mf-sec">
      <div class="mine-state" style="padding:6px 0">正在读取…</div>
    </div>

    <div v-else-if="phase === 'error'" class="mf-sec">
      <div class="mine-state">{{ err || '读取失败' }}</div>
      <div class="ws-acts">
        <button class="ws-reset" type="button" @click="load">重试</button>
      </div>
    </div>

    <template v-else-if="model">
      <!-- 卡1 必填 -->
      <div class="mf-sec">
        <div class="mf-f">
          <div class="mf-lline">
            <div class="mf-l">Bug 标题<span class="req">*</span></div>
            <div class="mf-meta">
              <span v-if="model.code" class="code">{{ model.code }}</span>
              <span class="mf-cnt">{{ titleLen }} / 100</span>
            </div>
          </div>
          <input
            v-model="model.title"
            class="mf-input"
            :class="{ 'mf-err': titleErr }"
            maxlength="100"
            placeholder="一句话说清问题"
            aria-label="Bug 标题"
          >
        </div>
        <div class="mf-f">
          <div class="mf-l">Bug 描述</div>
          <div class="mrt">
            <div
              ref="descEl"
              class="mrt-body"
              contenteditable="true"
              data-ph="描述现象、复现步骤与期望结果"
              @input="onDescInput"
            ></div>
          </div>
        </div>
      </div>

      <!-- 卡2 归属 -->
      <div class="mf-sec">
        <div class="mf-f">
          <div class="mf-l">所属产品<span class="req">*</span> / 所属模块</div>
          <div class="mf-row">
            <FormSelect
              :model-value="model.projectId"
              :options="projects"
              :empty-label="projectsLoaded ? '请选择产品' : '产品读取中…'"
              num
              @update:model-value="onProjectChange"
              @picked="(l) => onPick('projectId', l)"
            />
            <FormSelect
              v-model="model.projectModuleId"
              :options="modules"
              :empty-label="model.projectId ? '请选择模块' : '先选产品'"
              num
              @picked="(l) => onPick('projectModuleId', l)"
            />
          </div>
        </div>
        <div class="mf-f">
          <div class="mf-l">焦点 / 关联任务</div>
          <div class="mf-row">
            <FormSelect
              v-model="model.focusId"
              :options="focusOpts"
              :empty-label="focusLoaded ? '请选择焦点' : '焦点读取中…'"
              num
              @picked="(l) => onPick('focusId', l)"
            />
            <FormSelect
              v-model="model.taskId"
              :options="tasks"
              :empty-label="model.projectId ? '请选择任务' : '先选产品'"
              num
              @picked="(l) => onPick('taskId', l)"
            />
          </div>
        </div>
      </div>

      <!-- 卡3 属性 -->
      <div class="mf-sec">
        <div class="mf-f">
          <div class="mf-l">严重程度 / 优先级</div>
          <div class="mf-row">
            <FormSelect v-model="model.severity" :options="BUG_SEV_ITEMS" empty-label="请选择严重程度" />
            <FormSelect v-model="model.priority" :options="BUG_PRIO_ITEMS" empty-label="请选择优先级" />
          </div>
        </div>
        <div class="mf-f">
          <div class="mf-l">提出人 / 指派人</div>
          <div class="mf-row">
            <FormSelect
              v-model="model.proposerId"
              :options="people"
              empty-label="请选择提出人"
              num
              @picked="(l) => onPick('proposerId', l)"
            />
            <FormSelect
              v-model="model.assigneeId"
              :options="people"
              empty-label="请选择指派人"
              num
              @picked="(l) => onPick('assigneeId', l)"
            />
          </div>
        </div>
        <div class="mf-f">
          <div class="mf-l">测试人 / 开始解决日期</div>
          <div class="mf-row">
            <FormSelect
              v-model="model.testerId"
              :options="people"
              empty-label="请选择测试人"
              num
              @picked="(l) => onPick('testerId', l)"
            />
            <FormDateTime v-model="model.startResolveDate" empty-label="选择开始解决" />
          </div>
        </div>
      </div>

      <template v-if="mode === 'edit'">
        <!-- 卡4 流转（折叠） -->
        <div class="mf-sec mf-foldsec" :class="{ open: openFolds['flow'] }">
          <div class="mf-h" @click="toggleFold('flow')">
            <h2>流转</h2>
            <span class="sum">
              {{ MINE_STATUS[model.status] || '激活' }}<template v-if="model.resolverName"> · {{ model.resolverName }}</template>
            </span>
            <span class="chev">
              <svg viewBox="0 0 24 24">
                <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </span>
          </div>
          <div class="mf-fold">
            <div class="mf-f">
              <div class="mf-l">状态 / 解决人</div>
              <div class="mf-row">
                <FormSelect v-model="model.status" :options="BUG_STATUS_ITEMS" empty-label="请选择状态" />
                <FormSelect
                  v-model="model.resolverId"
                  :options="people"
                  empty-label="请选择解决人"
                  num
                  @picked="(l) => onPick('resolverId', l)"
                />
              </div>
            </div>
            <div class="mf-f">
              <div class="mf-l">解决方案</div>
              <FormSelect v-model="model.resolution" :options="BUG_RES_ITEMS" empty-label="请选择解决方案" />
            </div>
            <div class="mf-f">
              <div class="mf-l">解决日期 / 解决实际工时</div>
              <div class="mf-row">
                <FormDateTime v-model="model.resolvedDate" empty-label="选择解决日期" />
                <FormNumber v-model="model.resolveActualHours" aria="解决实际工时" />
              </div>
            </div>
            <div class="mf-f">
              <div class="mf-l">关闭人 / 关闭日期</div>
              <div class="mf-row">
                <FormSelect
                  v-model="model.closerId"
                  :options="people"
                  empty-label="请选择关闭人"
                  num
                  @picked="(l) => onPick('closerId', l)"
                />
                <FormDateTime v-model="model.closedDate" empty-label="选择关闭日期" />
              </div>
            </div>
          </div>
        </div>

        <!-- 卡5 测试（折叠） -->
        <div class="mf-sec mf-foldsec" :class="{ open: openFolds['test'] }">
          <div class="mf-h" @click="toggleFold('test')">
            <h2>测试</h2>
            <span class="sum">
              {{ model.testerName ? '测试人 ' + model.testerName : model.testerId ? '已指定测试人' : '未指定测试人' }}
            </span>
            <span class="chev">
              <svg viewBox="0 0 24 24">
                <path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </span>
          </div>
          <div class="mf-fold">
            <div class="mf-f">
              <div class="mf-l">测试开始 / 测试截止</div>
              <div class="mf-row">
                <FormDateTime v-model="model.testStartDate" empty-label="选择测试开始" />
                <FormDateTime v-model="model.testDueDate" empty-label="选择测试截止" />
              </div>
            </div>
            <div class="mf-f">
              <div class="mf-l">测试实际工时</div>
              <FormNumber v-model="model.testActualHours" aria="测试实际工时" />
            </div>
          </div>
        </div>
      </template>
    </template>

    <div class="mf-foot">
      <button class="mf-cancel" type="button" @click="cancel">取消</button>
      <button class="mf-save" type="button" :disabled="busy || phase !== 'ok'" @click="save">
        {{ busy ? '保存中…' : '保存' }}
      </button>
    </div>
  </div>
</template>
