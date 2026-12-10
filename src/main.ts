import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import { loadAuth, authState } from './lib/auth'
import { setExpiredHandler } from './lib/http'
import './styles/legacy.css'

/* 启动顺序：先把登录态读出来，再挂路由。
   反过来的话 beforeEach 首次执行时还是未登录，会把带着 tab 直接打开的地址弹回登录页。 */
authState.auth = loadAuth()

// 过期收尾交给路由：http 层只负责清凭证与提示，跳转在这里注册，避免 http ↔ router 互相 import
setExpiredHandler(() => {
  if (router.currentRoute.value.name !== 'login') router.replace({ name: 'login' })
})

createApp(App).use(router).mount('#app')
