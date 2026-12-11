<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toastState, toast } from './lib/toast'
import NoticeArea from './components/NoticeArea.vue'
import { authState, purgeAuth, warnIfExpiringSoon } from './lib/auth'

const route = useRoute()
const router = useRouter()

const logged = computed(() => !!(authState.auth && authState.auth.token))
const whoText = computed(() => {
  const a = authState.auth
  if (!a) return ''
  const name = a.realName || '用户' + (a.userId || '')
  return name + (a.deptName ? ' · ' + a.deptName : '')
})

/* 登录态下 body 加 login-mode：旧样式表里 .topbar 隐藏、main 撑满整屏都挂在这个类上。
   挂在 body 上而不是根节点，是为了复用原样式表而不改选择器。 */
watch(
  () => route.name,
  (name) => {
    document.body.classList.toggle('login-mode', name === 'login')
  },
  { immediate: true }
)

/* 子页全屏：旧实现里进入任意子页就把顶栏整条收起，只留返回条当出口（body.sub-screen）。
   登录页不算子页——它有自己的 login-mode 排版。 */
const subScreen = computed(() => {
  const name = String(route.name || '')
  return !!name && name !== 'home' && name !== 'login'
})

/* 返回条是 sticky top:var(--topbar-h)，子页里这个偏移必须归零，否则会悬在 48px 的空中；
   首页则要实测顶栏高度（含 env(safe-area-inset-*)），不能写死 44px */
function syncStickyOffsets(): void {
  const root = document.documentElement.style
  if (subScreen.value) {
    root.setProperty('--topbar-h', '0px')
    return
  }
  const el = document.querySelector('.topbar') as HTMLElement | null
  root.setProperty('--topbar-h', (el && el.offsetHeight ? el.offsetHeight : 44) + 'px')
}

watch(
  subScreen,
  async (on) => {
    document.body.classList.toggle('sub-screen', on)
    syncStickyOffsets()
    // 顶栏是 v-if 渲染的：等这一帧落定再量高度，才量得到真实值
    await nextTick()
    syncStickyOffsets()
  },
  { immediate: true }
)

function onResize(): void {
  syncStickyOffsets()
}

onMounted(() => {
  syncStickyOffsets()
  window.addEventListener('resize', onResize)
  // 与旧版一致：启动时若凭证剩余不足 5 分钟，提示一次「请及时保存」
  warnIfExpiringSoon()
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
})

/* 退出与旧实现一致：不二次确认，直接清凭证回登录页并提示 */
function doLogout(): void {
  authState.auth = null
  purgeAuth()
  router.replace({ name: 'login' })
  toast('已退出登录')
}
</script>

<template>
  <div class="app">
    <header v-if="logged" class="topbar">
      <div class="topbar-row">
        <div class="brand">
          <h1>中流OA</h1>
          <span class="who">{{ whoText }}</span>
        </div>
        <button class="logout" type="button" aria-label="退出登录" title="退出登录" @click="doLogout">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M9 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h3" />
            <path d="M15 8l4 4-4 4" />
            <path d="M19 12H9" />
          </svg>
        </button>
      </div>
    </header>

    <main>
      <!-- 旧版通知区在主视图最上方；空时高度 0，所以不占位 -->
      <NoticeArea />
      <RouterView />
    </main>

    <div class="toast" :class="{ center: toastState.center, show: toastState.show }" role="status" aria-live="polite">
      {{ toastState.msg }}
    </div>
  </div>
</template>
