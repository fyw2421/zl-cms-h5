import { createRouter, createWebHashHistory } from 'vue-router'
import LoginView from '../views/LoginView.vue'
import HomeView from '../views/HomeView.vue'
import ListShellView from '../views/ListShellView.vue'
import DetailView from '../views/DetailView.vue'
import BugFormView from '../views/BugFormView.vue'
import LogView from '../views/LogView.vue'
import MonthReportView from '../views/MonthReportView.vue'
import WorkStatView from '../views/WorkStatView.vue'
import { authState } from '../lib/auth'

/* 用 hash 路由：GitHub Pages 没有 SPA fallback，刷新子路径会直接 404；
   同时保住旧版已经在用的 #/xxx 深链形态（#/rd/bug/12/edit 这类地址栏写法不变） */
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: HomeView, meta: { requiresAuth: true } },
    { path: '/login', name: 'login', component: LoginView },
    // 日志：旧 hash 是 #/work/mine（我的日志）与 #/work/dept（部门日志），同一组件两个标签
    {
      path: '/work/:tab(mine|dept)',
      name: 'log',
      component: LogView,
      meta: { requiresAuth: true }
    },
    // 工作统计：旧 hash #/work/stat
    { path: '/work/stat', name: 'stat', component: WorkStatView, meta: { requiresAuth: true } },
    // 月度报表：汇总与明细同页两段，旧 hash #/work/msum 与 #/work/mdetail
    {
      path: '/work/:kind(msum|mdetail)',
      name: 'month',
      component: MonthReportView,
      meta: { requiresAuth: true }
    },
    // 列表壳：#/rd/require、#/me/focus …… 与旧版 hash 逐字一致
    {
      path: '/:domain(rd|me)/:key(require|task|bug|depttask|focus|problem)',
      name: 'list',
      component: ListShellView,
      meta: { requiresAuth: true }
    },
    // Bug 新增 / 编辑：旧版 hash 是 #/rd/bug/new 与 #/rd/bug/12/edit，这里逐字保持一致
    {
      path: '/:domain(rd|me)/bug/new',
      name: 'bug-new',
      component: BugFormView,
      meta: { requiresAuth: true }
    },
    {
      path: '/:domain(rd|me)/bug/:id(\\d+)/edit',
      name: 'bug-edit',
      component: BugFormView,
      meta: { requiresAuth: true }
    },
    // 详情：六个入口共用一套字段渲染（features/detail.ts）；「我的关注」靠 ?src= 还原源表
    {
      path: '/:domain(rd|me)/:key(require|task|bug|depttask|focus|problem)/:id',
      name: 'detail',
      component: DetailView,
      meta: { requiresAuth: true }
    },
    // 还没迁移的旧路由先回首页，迁移完成一个就补一条，避免 404 又避免静默留在空白页
    { path: '/:pathMatch(.*)*', redirect: '/' }
  ]
})

router.beforeEach((to) => {
  const logged = !!(authState.auth && authState.auth.token)
  if (to.meta.requiresAuth && !logged) return { name: 'login' }
  if (to.name === 'login' && logged) return { name: 'home' }
  return true
})

export default router
