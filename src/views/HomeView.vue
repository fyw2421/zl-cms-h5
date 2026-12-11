<script setup lang="ts">
import { authState } from '../lib/auth'
import { LIST_FEATURES } from '../features/lists'

/* 迁移过渡期的首页：入口按旧版分区铺开，登录/列表已经跑在 Vue 上。
   还留在旧单文件里的视图不在这里出现，避免点进去是一片空白。 */
const groups = [
  {
    title: '研发管理',
    items: LIST_FEATURES.filter((f) => f.kind.indexOf('rd-') === 0)
  },
  {
    title: '我的地盘',
    items: LIST_FEATURES.filter((f) => f.kind.indexOf('mine-') === 0)
  }
]

/* 旧版 hash 里研发是 #/rd/…、我的地盘是 #/me/…，kind 前缀 mine- 要映射成 me */
function domainOf(kind: string): string {
  return kind.indexOf('rd-') === 0 ? 'rd' : 'me'
}

function to(domain: string, key: string): { name: string; params: { domain: string; key: string } } {
  return { name: 'list', params: { domain, key } }
}

/* 工作管理与列表不同源：日志两标签共用一张纸（#/work/mine、#/work/dept），
   统计与报表各自一页；hash 与旧版一致，#/work/msum 与 #/work/mdetail 都落到报表页 */
type WorkItem = { title: string; to: { name: string; params?: Record<string, string> } }
const workItems: WorkItem[] = [
  { title: '我的日志', to: { name: 'log', params: { tab: 'mine' } } },
  { title: '部门日志', to: { name: 'log', params: { tab: 'dept' } } },
  { title: '工作统计', to: { name: 'stat' } },
  { title: '月度报表', to: { name: 'month', params: { kind: 'msum' } } }
]

/* 页面与发布口径都已迁完；这里只留一个「没有待迁移项」的空数组 */
const pending: string[] = []
</script>

<template>
  <div id="paneHome">
    <div class="card">
      <h2 style="font-size:16px;margin-bottom:4px">{{ authState.auth?.realName || '用户' }}</h2>
      <p style="color:var(--ink-3);font-size:13px">
        {{ authState.auth?.deptName || '未绑定部门' }}
      </p>
    </div>

    <div v-for="g in groups" :key="g.title" class="card" style="margin-top:12px">
      <h3 style="font-size:15px;margin-bottom:10px">{{ g.title }}</h3>
      <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px">
        <RouterLink
          v-for="f in g.items"
          :key="f.kind"
          :to="to(domainOf(f.kind), f.key)"
          style="display:flex;align-items:center;justify-content:center;min-height:44px;border-radius:10px;background:var(--fill);color:var(--brand);font-size:14px;font-weight:500;text-decoration:none"
        >
          {{ f.title }}
        </RouterLink>
      </div>
    </div>

    <div class="card" style="margin-top:12px">
      <h3 style="font-size:15px;margin-bottom:10px">工作管理</h3>
      <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:10px">
        <RouterLink
          v-for="w in workItems"
          :key="w.title"
          :to="w.to"
          style="display:flex;align-items:center;justify-content:center;min-height:44px;border-radius:10px;background:var(--fill);color:var(--brand);font-size:14px;font-weight:500;text-decoration:none"
        >
          {{ w.title }}
        </RouterLink>
      </div>
    </div>

    <div class="card" style="margin-top:12px">
      <h3 style="font-size:15px;margin-bottom:6px">迁移进度</h3>
      <p style="font-size:13px;color:var(--ink-2)">
        已迁移：登录、列表壳（研发 3 页 + 我的地盘 6 页）、六类详情页、Bug 表单（含附件/草稿/备注）、日志（我的日志 + 部门日志）、月度报表（汇总/明细）、工作统计（按月/季度/日期段）、部门日志截图预览
      </p>
      <p v-if="pending.length" style="font-size:13px;color:var(--ink-3);margin-top:6px">待迁移：{{ pending.join('、') }}</p>
      <p v-else style="font-size:13px;color:var(--ink-3);margin-top:6px">页面已全部迁完，发布也走 Vue 构建产物（dist → GitHub Pages）</p>
    </div>
  </div>
</template>
