import { createRouter, createWebHashHistory } from 'vue-router'
import LoginView from '../views/LoginView.vue'
import HomeView from '../views/HomeView.vue'
import { authState } from '../lib/auth'

/* 用 hash 路由：GitHub Pages 没有 SPA fallback，刷新子路径会直接 404；
   同时保住旧版已经在用的 #/xxx 深链形态（#/rd/bug/12/edit 这类地址栏写法不变） */
const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'home', component: HomeView, meta: { requiresAuth: true } },
    { path: '/login', name: 'login', component: LoginView },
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
