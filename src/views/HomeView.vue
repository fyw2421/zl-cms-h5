<script setup lang="ts">
import { useRouter } from 'vue-router'

/* 首页与旧单文件保持同一套 DOM/类名（#homeAll → .card.more-group → .mg-head + .mine-grid/.mine-cell）：
   样式全部来自 src/styles/legacy.css，图标、顺序、副标题都照旧版抄，不要在这里改视觉。
   三组顺序也与旧版 DOMAIN_KEYS 一致：工作管理 → 研发管理 → 我的地盘。 */
const router = useRouter()

/* 图标逐字取自旧文件：WORK_TILES（write/stat/msum）、RD_FEATURES、MINE_FEATURES。
   都是静态常量，v-html 不接任何用户数据。 */
const ICO = {
  write:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l10-10a2.5 2.5 0 00-3.6-3.6L4 16.4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M13.4 6.6l4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  stat:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><path d="M7 20v-6M12 20V8M17 20v-9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  msum:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.6" y="4.6" width="16.8" height="15.2" rx="2.4" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M3.6 9.4h16.8M8.6 9.4v10.4M15.4 9.4v10.4" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>',
  require:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.5h7.2l4.8 4.8v12.2H6z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M13.2 3.5v4.8H18M9 13h6M9 17h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  task:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.6" y="3.6" width="16.8" height="16.8" rx="4.2" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M8 12.3l2.6 2.6 5.4-5.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  bug:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7.6" y="8" width="8.8" height="11" rx="4.4" fill="none" stroke="currentColor" stroke-width="1.65"/><path d="M9.4 8V7a2.6 2.6 0 015.2 0v1" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round"/><path d="M7.7 11.9H4.6M19.4 11.9h-3.1M7.7 16.2H4.6M19.4 16.2h-3.1" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round"/></svg>',
  depttask:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 6.5h11M8.5 12h11M8.5 17.5h7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M3.4 6.4l1.3 1.3 2.3-2.4M3.4 11.9l1.3 1.3 2.3-2.4M3.4 17.4l1.3 1.3 2.3-2.4" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  focus:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.8l2.55 5.17 5.7.83-4.12 4.02.97 5.68L12 16.82l-5.1 2.68.97-5.68-4.12-4.02 5.7-.83z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  problem:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.6h16v10.2h-7.6L8.2 19.4v-3.6H4z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8 9.4h8M8 12.2h5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>'
} as const

type Tile = { label: string; path: string; icon: string }
type Group = { title: string; hint?: string; items: Tile[] }

/* 顺序、文案、图标全部对齐旧版 renderHome()：
   工作管理用 WORK_TILES（3 格，日志两标签只出一格）；研发 3 格；我的地盘 3×2。 */
const groups: Group[] = [
  {
    title: '工作管理',
    items: [
      { label: '日志', path: '/work/mine', icon: ICO.write },
      { label: '工作统计', path: '/work/stat', icon: ICO.stat },
      { label: '月度报表', path: '/work/msum', icon: ICO.msum }
    ]
  },
  {
    title: '研发管理',
    hint: 'Bug 可在手机上新增与编辑',
    items: [
      { label: '需求管理', path: '/rd/require', icon: ICO.require },
      { label: '任务管理', path: '/rd/task', icon: ICO.task },
      { label: 'Bug 管理', path: '/rd/bug', icon: ICO.bug }
    ]
  },
  {
    title: '我的地盘',
    hint: '指派给我的与我跟进的',
    items: [
      { label: '我的部门任务', path: '/me/depttask', icon: ICO.depttask },
      { label: '我的关注', path: '/me/focus', icon: ICO.focus },
      { label: '我的需求', path: '/me/require', icon: ICO.require },
      { label: '我的任务', path: '/me/task', icon: ICO.task },
      { label: '我的Bug', path: '/me/bug', icon: ICO.bug },
      { label: '我的反馈', path: '/me/problem', icon: ICO.problem }
    ]
  }
]

function go(path: string): void {
  router.push(path)
}
</script>

<template>
  <div id="paneHome">
    <div id="homeAll">
      <div v-for="g in groups" :key="g.title" class="card more-group">
        <div class="mg-head">
          <b>{{ g.title }}</b>
          <span v-if="g.hint">{{ g.hint }}</span>
        </div>
        <div class="mine-grid">
          <button
            v-for="t in g.items"
            :key="t.path"
            type="button"
            class="mine-cell"
            @click="go(t.path)"
          >
            <span class="feat-ico" v-html="t.icon"></span>
            <b>{{ t.label }}</b>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
