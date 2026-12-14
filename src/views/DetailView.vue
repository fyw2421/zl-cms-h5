<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../lib/http'
import { safeUrl, stripTags } from '../lib/html'
import { featureOf, kindOf, MINE_STATUS, MINE_TONE } from '../features/lists'
import type { ListItem } from '../features/lists'
import { bodySections, detailCfg, kvRows, mineDay, needPcTip } from '../features/detail'
import { deleteBug, addRemark } from '../api/bug'
import { draftDrop } from '../features/bugDraft'
import { dropSnapshot, readSnapshot } from '../features/listCache'
import { authState } from '../lib/auth'
import ConfirmDialog from '../components/ConfirmDialog.vue'
import { toast } from '../lib/toast'

/* 详情：六个入口共用一套字段清单（features/detail.ts），这里只管取数、分段、渲染。
   附件与流转记录是两条通用接口，晚一拍加载——它们失败不该挡住正文。 */

const route = useRoute()
const router = useRouter()

const kind = computed(() => kindOf(route.params.domain, route.params.key))

/* 详情地址有两种写法，都要认：
   旧版是 #/me/focus/pb2012（源表前缀直接拼在 id 前面），
   Vue 早期版本写成 #/me/focus/2012?src=pb。
   两种都要能开，生成的链接统一走旧版形态——收藏夹和微信里转出去的地址才不会失效。 */
const FOCUS_SRC_BY_PREFIX: Record<string, string> = { pt: 'ProjectTask', pr: 'ProjectRequirement', pb: 'ProjectBug', dt: 'DeptTask' }
const rawId = computed(() => String(route.params.id || ''))
const idInPath = computed(() => /^([a-z]{2})(\d+)$/.exec(rawId.value))
const id = computed(() => (idInPath.value ? idInPath.value[2] : rawId.value))
const src = computed(() => {
  const p = idInPath.value ? idInPath.value[1] : ''
  return FOCUS_SRC_BY_PREFIX[p] || String(route.query.src || '')
})
const feature = computed(() => featureOf(kind.value))
const cfg = computed(() => detailCfg(kind.value, src.value))

const data = ref<ListItem | null>(null)
const att = ref<Record<string, unknown>[]>([])
const rem = ref<Record<string, unknown>[]>([])
const phase = ref<'loading' | 'refreshing' | 'ok' | 'empty' | 'error'>('loading')
const err = ref('')
let seq = 0

const title = computed(() => {
  const f = feature.value
  if (!f) return '详情'
  return f.title.replace(/^我的/, '').replace(/管理$/, '') + '详情'
})

const statusKey = computed(() => String(data.value?.statusKey || data.value?.status || ''))
const statusText = computed(() => data.value?.statusText || MINE_STATUS[statusKey.value] || (statusKey.value ? statusKey.value : ''))
const tone = computed(() => MINE_TONE[statusKey.value] || 'wait')
const headCode = computed(() => String(data.value?.code || '—'))
const headTitle = computed(() => stripTags(data.value?.title || '') || '（无标题）')

const infoRows = computed(() => (cfg.value && data.value ? kvRows(cfg.value.info, data.value as Record<string, unknown>) : []))
const flowRows = computed(() => (cfg.value && data.value ? kvRows(cfg.value.flow, data.value as Record<string, unknown>) : []))
const sections = computed(() => (cfg.value && data.value ? bodySections(cfg.value.body, data.value as Record<string, unknown>) : []))

/* Bug 的备注抽屉与附件上传还在下一个切片：编辑/删除先接上，备注暂不出按钮 */
const bugKind = computed(() => kind.value === 'rd-bug' || kind.value === 'mine-bug')
const showTip = computed(() => !bugKind.value && needPcTip(statusKey.value, String(statusText.value)))

const confirmOpen = ref(false)
const deleting = ref(false)

/* 添加备注：正文按纯文本落库（换行包 <p>），提交后重拉附件与流转记录 */
const remarkOpen = ref(false)
const remarkText = ref('')
const remarkBusy = ref(false)

function openRemark(): void {
  const d = data.value
  if (!d || !d.objectId) {
    toast('缺少 objectId，无法添加备注')
    return
  }
  remarkText.value = ''
  remarkOpen.value = true
}

async function submitRemark(): Promise<void> {
  const d = data.value
  const txt = remarkText.value.trim()
  if (!d || !d.objectId) return
  if (!txt) {
    toast('请输入备注内容')
    return
  }
  if (remarkBusy.value) return
  remarkBusy.value = true
  try {
    await addRemark(String(d.objectId), txt)
    remarkOpen.value = false
    toast('备注已添加')
    rem.value = []
    loadExtra(d.objectId)
  } catch (e) {
    const msg = (e as Error).message
    if (msg === 'AUTH_EXPIRED') return
    toast(msg || '备注提交失败')
  } finally {
    remarkBusy.value = false
  }
}

function goEdit(): void {
  router.push({ name: 'bug-edit', params: { domain: route.params.domain, id: id.value } })
}

async function doDelete(): Promise<void> {
  if (deleting.value) return
  deleting.value = true
  try {
    await deleteBug(id.value)
    // 记录没了，它那份本地草稿也不该留着
    draftDrop(id.value, authState.auth?.userId)
    dropSnapshot() // 列表里那一行也得消失：回去必须重查
    confirmOpen.value = false
    toast('已删除')
    goBack()
  } catch (e) {
    const msg = (e as Error).message
    if (msg === 'AUTH_EXPIRED') return
    toast(msg || '删除失败')
  } finally {
    deleting.value = false
  }
}

const attachments = computed(() =>
  att.value.map((a) => {
    const name = String(a.name || a.fileName || a.originalName || a.title || '附件')
    return { name, url: safeUrl(a.url || a.fileUrl || a.path || a.downloadUrl || '') }
  })
)

/* 流转记录的正文可能是几千字的富文本，全铺开会把时间线拉成一屏一条，
   所以默认仍折叠到 120 字；但旧版只截断不给出口（120 字后就是省略号，
   再往下滚也看不到），这里补一个「展开/收起」。
   展开状态按条目 index 记，重拉列表（加备注后）就回到折叠，不记忆。 */
const REM_PREVIEW = 120
const openRemarkIdx = ref<Set<number>>(new Set())

function isOpen(i: number): boolean {
  return openRemarkIdx.value.has(i)
}

function toggleOpen(i: number): void {
  const next = new Set(openRemarkIdx.value)
  if (next.has(i)) next.delete(i)
  else next.add(i)
  openRemarkIdx.value = next
}

const remarks = computed(() =>
  rem.value.map((x, i) => {
    const content = String(x.content || '')
    const full = stripTags(content)
    const more = full.length > REM_PREVIEW
    const open = more && isOpen(i)
    const imgs = (content.match(/<img\b/gi) || []).length
    return {
      act: stripTags(x.contentType || '') || '更新',
      txt: more && !open ? full.slice(0, REM_PREVIEW) + '…' : full,
      more,
      open,
      imgs,
      day: mineDay(x.createTime),
      by: String(x.createBy || '')
    }
  })
)

async function loadExtra(objectId: unknown): Promise<void> {
  const c = cfg.value
  if (!c || !objectId) return
  const my = seq
  try {
    const [a, b] = await Promise.all([
      api<Record<string, unknown>[]>('get', '/Attachments/lists', { params: { entityType: c.entity, entityId: String(objectId) } }),
      api<Record<string, unknown>[]>('get', '/Remark/lists', { params: { entityType: c.entity, entityId: String(objectId) } })
    ])
    if (my !== seq) return
    att.value = a && a.code === 0 && Array.isArray(a.data) ? a.data : []
    // 流转记录按时间倒序：最新的在上，不依赖服务端返回顺序
    const list = b && b.code === 0 && Array.isArray(b.data) ? b.data.slice() : []
    rem.value = list.sort((x, y) => String(y.createTime || '').localeCompare(String(x.createTime || '')))
  } catch {
    /* 附件备注读不到就当没有，不影响正文 */
  }
}

/* 详情首屏先用列表里那行数据顶上：列表刚加载过同一条，编号/标题/状态/优先级/
   时间/提名人都在内存快照里，不必等一次往返才见字。主记录请求照发，回来覆盖（正文、
   附件、流转记录仍以详情接口为准）。只有快照里真找到这一行才顶，否则还是老样子先转圈。 */
function prefillFromList(): boolean {
  const c = cfg.value
  if (!c || !id.value) return false
  const snap = readSnapshot(kind.value)
  if (!snap) return false
  const row = snap.rows.filter((r) => String(r.id) === id.value)[0]
  if (!row) return false
  data.value = row
  phase.value = 'ok'
  return true
}

async function load(opts: { keep?: boolean; invalidate?: boolean } = {}): Promise<void> {
  const c = cfg.value
  const my = ++seq
  if (!c || !id.value) {
    phase.value = 'error'
    err.value = '这条记录分不出类型'
    return
  }
  const kept = !!opts.keep && phase.value === 'ok' && !!data.value
  phase.value = kept ? 'refreshing' : 'loading'
  err.value = ''
  if (!kept) {
    data.value = null
    att.value = []
    rem.value = []
  }

  try {
    const r = await api<ListItem>('get', c.api, { params: { id: id.value } })
    if (my !== seq) return
    if (!r || r.code !== 0) throw new Error((r && r.msg) || '详情读取失败')
    data.value = (r.data as ListItem) || null
    phase.value = data.value ? 'ok' : 'empty'
    /* 只有点「刷新」才清列表快照；从列表顶进来的首屏补拉不清，否则一进详情就把列表缓存废了 */
    if (opts.invalidate) dropSnapshot()
    if (data.value && data.value.objectId) loadExtra(data.value.objectId)
  } catch (e) {
    if (my !== seq) return
    const msg = (e as Error).message
    if (msg === 'AUTH_EXPIRED') return
    if (kept) {
      // 刷新失败不能把眼前这条内容清掉，退回旧数据 + 提示
      phase.value = 'ok'
      toast('刷新失败，仍显示上次内容')
      return
    }
    phase.value = 'error'
    err.value = msg
  }
}

/* 返回列表：有历史就退一层（旧版 detail → list 是 replace，不留详情这条），
   深链直接打开详情时才补一条 replace，避免退回站外 */
function goBack(): void {
  const state = window.history.state as { back?: string | null } | null
  if (state && state.back) {
    router.back()
    return
  }
  router.replace({ name: 'list', params: { domain: route.params.domain, key: route.params.key } })
}

watch(
  [kind, id, src],
  () => {
    /* 快照命中就带着内容出来，主记录请求在后台补正文/附件 */
    load({ keep: prefillFromList() })
  },
  { immediate: true }
)
</script>

<template>
  <div id="mineDetail">
    <div class="sub-head">
      <button class="sub-back" type="button" aria-label="返回列表" @click="goBack">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <div class="sub-title">{{ title }}</div>
      <button
        v-if="cfg"
        class="sub-act"
        type="button"
        aria-label="刷新详情"
        :disabled="phase === 'loading' || phase === 'refreshing'"
        @click="load({ keep: true, invalidate: true })"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <polyline points="21 4 21 10 15 10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
          <path d="M19.5 15a7.5 7.5 0 1 1-1.7-7.9L21 10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
        </svg>
      </button>
    </div>

    <div class="card md-card">
      <div v-if="!cfg" class="mine-state">
        这条记录分不出类型<span class="ms-ib">从列表里点开就能看到详情</span>
      </div>

      <div v-else-if="phase === 'loading'" class="mine-state">正在读取…</div>

      <div v-else-if="phase === 'error' || !data" class="mine-state">
        {{ err || '详情读取失败' }}
      </div>

      <template v-else>
        <div class="md-top">
          <span class="md-code">{{ headCode }}</span>
          <span v-if="statusText" class="mi-state" :class="tone">{{ statusText }}</span>
        </div>
        <div class="md-title">{{ headTitle }}</div>

        <div v-if="infoRows.length" class="md-sec first">
          <h4>基本信息</h4>
          <div v-for="row in infoRows" :key="row.k" class="md-kv">
            <span class="md-k">{{ row.k }}</span><span class="md-v">{{ row.v }}</span>
          </div>
        </div>

        <div v-for="s in sections" :key="s.title" class="md-sec">
          <h4>{{ s.title }}</h4>
          <div v-if="s.empty" class="md-text mute">未填写</div>
          <!-- 富文本已过白名单（只留段落/标题/加粗/代码/列表/链接/位图），图片单独成块 -->
          <div v-else class="md-text md-rich" v-html="s.html"></div>
        </div>

        <div v-if="flowRows.length" class="md-sec">
          <h4>流转</h4>
          <div v-for="row in flowRows" :key="row.k" class="md-kv">
            <span class="md-k">{{ row.k }}</span><span class="md-v">{{ row.v }}</span>
          </div>
        </div>

        <div v-if="attachments.length" class="md-sec">
          <h4>附件</h4>
          <div class="md-att">
            <template v-for="(a, i) in attachments" :key="i">
              <!-- 危险 scheme 降级为不可点文本 -->
              <a v-if="a.url" :href="a.url" target="_blank" rel="noopener">{{ a.name }}</a>
              <span v-else class="md-att-x">{{ a.name }}</span>
            </template>
          </div>
        </div>

        <div v-if="remarks.length" class="md-sec">
          <h4>流转记录</h4>
          <div class="md-tl">
            <div v-for="(x, i) in remarks" :key="i" class="md-tl-i">
              <span class="md-tl-t">{{ x.day }}</span>
              <span class="md-tl-x">
                <b class="md-tl-act">{{ x.act }}</b>
                <template v-if="x.txt">{{ x.txt }}</template>
                <span v-if="x.imgs" class="md-tl-im">图 {{ x.imgs }}</span>
                <button
                  v-if="x.more"
                  type="button"
                  class="md-tl-more"
                  :aria-expanded="x.open"
                  @click="toggleOpen(i)"
                >{{ x.open ? '收起' : '展开' }}</button>
              </span>
              <span v-if="x.by" class="md-tl-by">{{ x.by }}</span>
            </div>
          </div>
        </div>
        <div v-if="bugKind" class="md-acts">
          <button type="button" @click="openRemark">添加备注</button>
          <button class="danger" type="button" @click="confirmOpen = true">删除</button>
          <button class="primary" type="button" @click="goEdit">编辑</button>
        </div>
      </template>
    </div>

    <p v-if="showTip" class="md-tip">完成、关闭、转交等操作请在电脑端办理</p>

    <ConfirmDialog
      :open="confirmOpen"
      title="删除 Bug"
      :text="'确定要删除Bug &quot;' + headTitle + '&quot; 吗？'"
      ok-label="删除"
      danger
      :busy="deleting"
      @ok="doDelete"
      @cancel="confirmOpen = false"
    />

    <!-- 添加备注：与 PC 同走 /Remark/add，正文按纯文本落库 -->
    <div v-if="remarkOpen" class="ws-sheet-mask" role="dialog" aria-modal="true" @click.self="remarkOpen = false">
      <div class="ws-sheet">
        <h4>添加备注</h4>
        <textarea
          v-model="remarkText"
          class="rm-ta"
          placeholder="补充说明、处理过程或与测试的约定…"
          aria-label="备注内容"
        ></textarea>
        <div class="rm-acts">
          <button class="ws-sheet-cancel" type="button" @click="remarkOpen = false">取消</button>
          <button class="rm-ok" type="button" :disabled="remarkBusy" @click="submitRemark">
            {{ remarkBusy ? '提交中…' : '提交' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
