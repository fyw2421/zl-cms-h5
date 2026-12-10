<script setup lang="ts">
import { computed } from 'vue'
import { MINE_PRIO, MINE_PRIO_CLASS, MINE_STATUS, MINE_TONE, FOCUS_SRC_PREFIX } from '../features/lists'
import type { ListFeature, ListItem } from '../features/lists'

/* 结果卡：一张卡只说一件事——「这是什么、现在什么状态、谁在推进」。
   优先级只留标签（严重程度不占列表版面，进详情看）；
   红框只给「紧急且未收尾」，收尾的存量不该在当前页喊人动手。 */
const props = defineProps<{
  feature: ListFeature
  item: ListItem
}>()

const emit = defineEmits<{ (e: 'open', payload: { id: string; src: string }): void }>()

function stripTags(s: unknown): string {
  return String(s || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const code = computed(() => String(props.item.code || props.item.taskCode || ''))
const title = computed(() => stripTags(props.item.title || props.item.taskTitle || props.item.description) || '（无标题）')

const prioText = computed(() => {
  const p = props.item.priority
  const mapped = MINE_PRIO[String(p)]
  if (mapped !== undefined) return mapped
  return p !== '' && p !== null && p !== undefined ? String(p) : ''
})
const prioCls = computed(() => MINE_PRIO_CLASS[prioText.value] || '')

const segs = computed(() =>
  [props.item.businessName || props.item.projectName || props.item.sourceName || '', props.item.typeName || props.item.moduleName || ''].filter(Boolean)
)

const statusKey = computed(() => String(props.item.statusKey || props.item.status || ''))
const statusText = computed(() => props.item.statusText || MINE_STATUS[statusKey.value] || (statusKey.value ? statusKey.value : ''))
const tone = computed(() => MINE_TONE[statusKey.value] || 'wait')
const isOpen = computed(() => {
  const t = MINE_TONE[statusKey.value]
  return t === 'wait' || t === 'run'
})

const urgent = computed(
  () => props.feature.kind !== 'mine-problem' && prioCls.value === 'urgent' && isOpen.value
)

const meta = computed(() => {
  const r = props.item
  const out: Array<{ k?: string; v?: string }> = []
  if (r.proposerName) out.push({ k: '提出 ', v: r.proposerName })
  if (r.creatorName && r.creatorName !== r.proposerName) out.push({ k: '创建 ', v: r.creatorName })
  if (r.assigneeName) out.push({ k: '指派 ', v: r.assigneeName })
  if (r.completerName) out.push({ k: '完成 ', v: r.completerName })
  if (r.resolverName) out.push({ k: '解决 ', v: r.resolverName })
  if (r.answererName) out.push({ k: '解答 ', v: r.answererName })
  const day = String(r.createTime || r.proposedTime || '')
  if (day) out.push({ v: day.length >= 10 ? day.slice(0, 10) : day })
  return out
})

const focusKind = computed(() => props.feature.kind === 'mine-focus')
const detailId = computed(() => String((focusKind.value ? props.item.sourceId : props.item.id) || ''))
const detailSrc = computed(() => (focusKind.value ? FOCUS_SRC_PREFIX[String(props.item.sourceType || '')] || '' : ''))
const linkable = computed(() => !!detailId.value && (!focusKind.value || !!detailSrc.value))

function open(): void {
  if (!linkable.value) return
  emit('open', { id: detailId.value, src: detailSrc.value })
}
</script>

<template>
  <div
    class="mi-card"
    :class="{ 'mi-link': linkable, 'mi-p-urgent': urgent }"
    @click="open"
  >
    <div class="mi-top">
      <span class="mi-code" :class="{ mute: !code }">{{ code || '—' }}</span>
      <span v-if="prioText" class="mi-tag" :class="prioCls ? 'mi-tag-' + prioCls : ''">{{ prioText }}</span>
      <span v-if="statusText" class="mi-state" :class="tone">{{ statusText }}</span>
    </div>
    <div class="mi-title">{{ title }}</div>
    <div v-if="segs.length" class="mi-sub">
      <span v-for="s in segs" :key="s">{{ s }}</span>
    </div>
    <div v-if="meta.length" class="mi-meta">
      <span v-for="(m, i) in meta" :key="i"><template v-if="m.k">{{ m.k }}<b>{{ m.v }}</b></template><template v-else>{{ m.v }}</template></span>
    </div>
  </div>
</template>
