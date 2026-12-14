<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import FormSelect from '../components/FormSelect.vue'
import FormDateTime from '../components/FormDateTime.vue'
import FormNumber from '../components/FormNumber.vue'
import RichEditor from '../components/RichEditor.vue'
import AttachmentField from '../components/AttachmentField.vue'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import {
  deleteAttachment,
  fetchBugAttachments,
  fetchBugById,
  fetchFocusOptions,
  fetchModuleOptions,
  fetchProjects,
  fetchTaskOptions,
  saveBugForm
} from '../api/bug'
import { fetchPeople } from '../api/lists'
import type { OptPair } from '../api/bug'
import { BUG_PRIO_ITEMS, BUG_RES_ITEMS, BUG_SEV_ITEMS, BUG_STATUS_ITEMS, bugBlankModel, bugPayload, bugValidate } from '../features/bug'
import type { BugModel } from '../features/bug'
import { draftClear, draftFieldsOf, draftFind, draftPut, draftTime } from '../features/bugDraft'
import { dropSnapshot } from '../features/listCache'
import type { DraftFields, DraftRecord } from '../features/bugDraft'
import { sanitizeRich, stripTags } from '../lib/html'
import { MINE_STATUS } from '../features/lists'
import { authState } from '../lib/auth'
import { BUG_ATT_LIMIT, uploadAttachment, uploadDescriptionImage } from '../lib/upload'
import type { AttachItem } from '../lib/upload'
import { toast } from '../lib/toast'

/* Bug 新增 / 编辑：字段与校验照旧实现搬，排版仍是「几张小卡」。
   这一版补齐描述工具栏/全屏、附件、本地草稿；写回服务端的内容仍过白名单。 */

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
/** 编辑区内容的重置信号：换记录/恢复草稿时 +1，编辑器据此重写 innerHTML */
const editorReset = ref(0)

const files = ref<AttachItem[]>([])
const uploading = ref(false)
const attDirty = ref(false)

const dirty = ref(false)
const baseFields = ref<DraftFields | null>(null)
const draft = ref<DraftRecord | null>(null)
const draftFailed = ref(false)
let draftTimer: number | null = null
/* 按钮路径已经同步落过草稿：卸载时别再写第二遍（旧版 leaveFlushed 同义） */
let leaveFlushed = false

const confirm = reactive<{ open: boolean; title: string; text: string; ok: string; action: (() => void) | null }>({
  open: false,
  title: '',
  text: '',
  ok: '确定',
  action: null
})
const confirmBusy = ref(false)

const projects = ref<OptPair[]>([])
const focusOpts = ref<OptPair[]>([])
const people = ref<OptPair[]>([])
const modules = ref<OptPair[]>([])
const tasks = ref<OptPair[]>([])
const projectsLoaded = ref(false)
const focusLoaded = ref(false)
const peopleLoaded = ref(false)

const openFolds = reactive<Record<string, boolean>>({})

const title = computed(() => (mode.value === 'new' ? '新增Bug' : '编辑Bug'))
const titleLen = computed(() => Array.from(String(model.value?.title || '')).length)
const titlePlaceholder = '一句话说清问题'
/* 新建时光标要落在标题上（旧版行为，手机落地即弹键盘） */
const titleInput = ref<HTMLInputElement | null>(null)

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
  } else {
    let t = labelText
    // 任务标签是「编号 - 标题」，名字字段只存标题
    if (key === 'taskId') {
      const cut = t.indexOf(' - ')
      if (cut > 0) t = t.slice(cut + 3)
    }
    m[nameKey] = t.replace(/^[\s\u3000]+/, '').trim()
  }
  markDirty()
  queueDraft()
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
  markDirty()
  await ensureProjectDeps(m.projectId)
  queueDraft()
}

function toggleFold(k: string): void {
  openFolds[k] = !openFolds[k]
}

/* ---------- 变更标记与本地草稿 ---------- */

function markDirty(): void {
  dirty.value = true
}

function onTitleInput(): void {
  titleErr.value = false
  markDirty()
  queueDraft()
}

function onEditorInput(html: string): void {
  descLive.value = html
  descDirty.value = true
  markDirty()
  queueDraft()
}

/* 全屏取消要把内容与脏标记一起还原，所以开的时候先存一份。
   dirty 也要存：取消时编辑器会先 emit 一次 update:html 把页面标脏，
   不还原就等于「什么都没改」却要弹一次「返回后将丢失」。 */
let fsSnap: { descLive: string; descDirty: boolean; dirty: boolean } | null = null

function onFsOpen(): void {
  fsSnap = { descLive: descLive.value, descDirty: descDirty.value, dirty: dirty.value }
}

function onFsClose(kept: boolean): void {
  if (!kept && fsSnap) {
    descLive.value = fsSnap.descLive
    descDirty.value = fsSnap.descDirty
    dirty.value = fsSnap.dirty
    // 取消 = 全屏里写的半成品不要了：防抖可能已把它落进草稿，按还原后的状态收尾
    if (dirty.value) {
      queueDraft()
    } else if (!draft.value) {
      // 没有待处理的旧草稿时才删；有提示条时草稿本来就没被覆盖过
      clearDraft()
    }
  }
  fsSnap = null
}

function currentDraftKey(): { mode: 'new' | 'edit'; id: string | number; userId: string | undefined } {
  return { mode: mode.value, id: id.value, userId: authState.auth?.userId }
}

/* 卸载兜底落盘时路由已经切走了：`mode`/`id` 会算到新路由上（编辑态会落进「新建」槽）。
   所以进页时把键钉下来，落盘一律用它。 */
let draftKeySnap = currentDraftKey()

/** 600ms 防抖：每敲一个字都写 localStorage 会卡，太晚又容易在返回时丢 */
function queueDraft(): void {
  // 草稿提示条还没处理（恢复/丢弃）时先不覆盖，否则随手改个标题就把旧草稿冲掉了
  if (draft.value) return
  if (draftTimer) window.clearTimeout(draftTimer)
  draftTimer = window.setTimeout(() => {
    draftTimer = null
    putDraft()
  }, 600)
}

function putDraft(): boolean {
  const m = model.value
  if (!m || phase.value !== 'ok') return false
  const ok = draftPut({
    ...draftKeySnap,
    model: m,
    baseFields: baseFields.value,
    descLive: descLive.value,
    descDirty: descDirty.value,
    dirty: dirty.value,
    pending: draft.value
  })
  draftFailed.value = !ok
  return ok
}

function clearDraft(): void {
  if (draftTimer) {
    window.clearTimeout(draftTimer)
    draftTimer = null
  }
  draftClear(draftKeySnap.mode, draftKeySnap.id, draftKeySnap.userId)
  draft.value = null
  draftFailed.value = false
}

function restoreDraft(): void {
  const d = draft.value
  const m = model.value
  if (!d || !m) return
  m.title = String(d.title || '')
  if (d.descDirty) {
    descLive.value = String(d.desc || '')
    descDirty.value = true
  }
  const nf = d.fields || {}
  ;(Object.keys(nf) as Array<keyof typeof nf>).forEach((k) => {
    ;(m as Record<string, unknown>)[k as string] = nf[k]
  })
  dirty.value = true
  draft.value = null
  editorReset.value += 1
  toast('已恢复草稿，记得保存')
  // 产品被草稿换过：模块与任务要重拉，否则下拉里是旧产品的候选
  ensureProjectDeps(m.projectId)
}

function discardDraftNow(): void {
  clearDraft()
  toast('草稿已丢弃')
}

function discardDraft(): void {
  const d = draft.value
  const len = d ? stripTags(sanitizeRich(d.desc || '')).length + String(d.title || '').length : 0
  if (len > 60) {
    askConfirm('丢弃草稿？', '这份草稿有 ' + len + ' 字，丢弃后将无法找回。', '丢弃', discardDraftNow)
    return
  }
  discardDraftNow()
}

/* ---------- 附件 ---------- */

async function addFiles(list: File[]): Promise<void> {
  if (!list.length || uploading.value) return
  const m = model.value
  uploading.value = true
  try {
    for (const f of list) {
      if (files.value.length >= BUG_ATT_LIMIT) {
        toast('最多 ' + BUG_ATT_LIMIT + ' 个附件')
        break
      }
      try {
        const item = await uploadAttachment(f, m?.objectId)
        files.value.push(item)
        markDirty()
        attDirty.value = true
        queueDraft()
      } catch (e) {
        const msg = (e as Error).message
        if (msg === 'AUTH_EXPIRED') return
        toast(msg || '上传失败')
      }
    }
  } finally {
    uploading.value = false
  }
}

async function removeFile(i: number): Promise<void> {
  const x = files.value[i]
  if (!x) return
  // 已挂到服务端的附件要真删；新建态还没提交的直接从列表移除
  if (x.id && model.value?.objectId) {
    try {
      await deleteAttachment(x.id)
    } catch (e) {
      const msg = (e as Error).message
      if (msg === 'AUTH_EXPIRED') return
      toast(msg || '删除失败')
      return
    }
  }
  files.value.splice(i, 1)
  markDirty()
  attDirty.value = true
  queueDraft()
}

/* ---------- 读数据 ---------- */

async function load(): Promise<void> {
  phase.value = 'loading'
  ready = false
  draftKeySnap = currentDraftKey()
  err.value = ''
  descDirty.value = false
  descLive.value = ''
  dirty.value = false
  leaveFlushed = false
  files.value = []
  attDirty.value = false
  draft.value = null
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
    await ensureGlobal()
    await ensureProjectDeps(m.projectId)
    if (m.objectId) {
      // 附件读不到就当没有，不挡表单
      files.value = await fetchBugAttachments(m.objectId).catch(() => [] as AttachItem[])
    }
    baseFields.value = draftFieldsOf(m)
    draft.value = draftFind({ ...currentDraftKey(), model: m })
    editorReset.value += 1
    phase.value = 'ok'
    ready = true
    if (mode.value === 'new' && !m.title) {
      // 与旧版一致：60ms 后聚焦标题，少一次点击
      nextTick(() => window.setTimeout(() => titleInput.value?.focus(), 60))
    }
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
    const newId = await saveBugForm(
      m,
      bugPayload({ model: m, descLive: descLive.value, descDirty: descDirty.value, files: files.value })
    )
    dirty.value = false
    attDirty.value = false
    clearDraft() // 已进服务端，本地草稿作废
    dropSnapshot() // 新旧 Bug 都进了库：列表那份内存快照作废，回去重查（旧版清 lastKey）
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

function askConfirm(t: string, text: string, okLabel: string, action: () => void): void {
  confirm.title = t
  confirm.text = text
  confirm.ok = okLabel
  confirm.action = action
  confirm.open = true
}

function runConfirm(): void {
  const fn = confirm.action
  confirm.open = false
  confirm.action = null
  if (fn) fn()
}

function leave(): void {
  const go = (): void => {
    if (mode.value === 'edit') {
      router.replace({ name: 'detail', params: { domain: route.params.domain, key: 'bug', id: id.value } })
    } else {
      router.replace({ name: 'list', params: { domain: route.params.domain, key: 'bug' } })
    }
  }
  const m = model.value
  if (!m || !dirty.value) {
    go()
    return
  }
  if (draftTimer) {
    window.clearTimeout(draftTimer)
    draftTimer = null
  }
  const drafted = putDraft()
  if (drafted) leaveFlushed = true
  if (!drafted) {
    // 写不进去就别偷偷吞掉：回去就等于这次改动丢了
    askConfirm('草稿没能保存', '本机存储写入失败，返回后这次改动将丢失。', '仍然返回', go)
    return
  }
  if (attDirty.value) {
    askConfirm('附件还没提交', '附件已上传但未随 Bug 保存，返回后可能不再显示。文字改动已存本地草稿。', '仍然返回', go)
    return
  }
  toast('已存本地草稿，返回后可恢复')
  go()
}

function cancel(): void {
  leave()
}

onMounted(load)
watch([kind, mode, id], () => load())

/* 选择器/日期/工时这类「值直接改在 model 上」的字段也计入脏标记并排草稿；
   读数据期间不响应，否则刚载入就被标成「改动过」 */
let ready = false
watch(
  model,
  () => {
    if (!ready || !model.value) return
    markDirty()
    queueDraft()
  },
  { deep: true }
)

/* 系统返回 / 侧滑这类不经过「返回」按钮的离开：卸载前补落一次草稿，
   否则改动后 600ms 内离开，这段内容就随组件一起没了。
   按钮路径 leave() 已经同步写过（leaveFlushed），这里只兜没人管的那些。 */
onBeforeUnmount(() => {
  if (draftTimer) {
    window.clearTimeout(draftTimer)
    draftTimer = null
  }
  if (phase.value !== 'ok' || !model.value || !dirty.value || leaveFlushed) return
  leaveFlushed = !!putDraft()
})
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

    <!-- 旧版把整叠表单放在 #bfBody 里：#mineForm 是 flex + gap:4px，
         少了这层，卡与卡之间会多出 4px，整页比旧版高 8px -->
    <div id="bfBody">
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
      <!-- 草稿提示条：进来就看得见，恢复/丢弃都不打断整页表单 -->
      <div v-if="draft" class="mf-draft">
        <span class="txt">检测到 <b>{{ draftTime(draft.updatedAt) }}</b> 的未保存草稿</span>
        <button type="button" @click="restoreDraft">恢复</button>
        <button type="button" @click="discardDraft">丢弃</button>
      </div>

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
            ref="titleInput"
            v-model="model.title"
            class="mf-input"
            :class="{ 'mf-err': titleErr }"
            maxlength="100"
            :placeholder="titlePlaceholder"
            aria-label="Bug 标题"
            @input="onTitleInput"
          >
        </div>
        <div class="mf-f">
          <div class="mf-l">Bug 描述</div>
          <RichEditor
            :initial-html="descDirty ? descLive : model.description || ''"
            :reset-token="editorReset"
            :upload-image="uploadDescriptionImage"
            @update:html="onEditorInput"
            @fs-open="onFsOpen"
            @fs-close="onFsClose"
          />
        </div>
        <div class="mf-f">
          <div class="mf-l">
            附件 <span style="font-weight: 400; color: var(--ink-4)">{{ files.length }} / {{ BUG_ATT_LIMIT }}</span>
          </div>
          <AttachmentField :files="files" :limit="BUG_ATT_LIMIT" :uploading="uploading" @add="addFiles" @remove="removeFile" />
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
    </div>

    <div class="mf-foot">
      <button class="mf-cancel" type="button" @click="cancel">取消</button>
      <button class="mf-save" type="button" :disabled="busy || phase !== 'ok'" @click="save">
        {{ busy ? '保存中…' : '保存' }}
      </button>
    </div>

    <!-- 返回时草稿写不进去 / 附件未提交：两条都拦一下，别静默丢改动 -->
    <ConfirmDialog
      :open="confirm.open"
      :title="confirm.title"
      :text="confirm.text"
      :ok-label="confirm.ok"
      danger
      :busy="confirmBusy"
      @ok="runConfirm"
      @cancel="confirm.open = false"
    />
  </div>
</template>
