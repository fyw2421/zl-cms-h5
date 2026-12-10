<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { toastState, toast } from './lib/toast'
import { authState, purgeAuth } from './lib/auth'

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
      <RouterView />
    </main>

    <div class="toast" :class="{ center: toastState.center, show: toastState.show }" role="status" aria-live="polite">
      {{ toastState.msg }}
    </div>
  </div>
</template>
