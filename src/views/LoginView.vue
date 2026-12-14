<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../lib/http'
import { authState, jwtExpMs, lastUser, saveAuth, saveLastUser } from '../lib/auth'
import { toast } from '../lib/toast'

/* 登录视图：行为与旧实现逐条对齐（校验文案、按钮态、错误槽、成功后跳首页）。
   差别只在渲染方式——旧版是 innerHTML 拼字符串，这里是模板绑定。 */

interface LoginData {
  token: string
  userId?: string | number
  deptId?: string | number
  realName?: string
  role?: string
}

const router = useRouter()
const base = import.meta.env.BASE_URL

/* 只记账号、不记密码：进来先把上次的账号填好，密码框留空（浏览器/钥匙串能接管的就让它接管）。
   这个值在登出后也保留，见 lib/auth.ts 的 STORE_LAST_USER。 */
const remembered = lastUser()
const username = ref(remembered)
const password = ref('')
const busy = ref(false)
const notice = ref<{ type: 'error' | 'info' | 'warn'; msg: string } | null>(null)
const tipsOpen = ref(false)

function loginError(msg: string): void {
  notice.value = { type: 'error', msg }
}

async function doLogin(): Promise<void> {
  const u = username.value.trim()
  const p = password.value

  if (!u) return loginError('请输入账号或手机号')
  if (!p) return loginError('请输入密码')
  if (p.length < 6) return loginError('密码长度不能少于 6 位')

  busy.value = true
  notice.value = null

  try {
    const r = await api<LoginData>('post', '/value/Login', { body: { username: u, password: p } })
    if (!r || r.code !== 0 || !r.data || !r.data.token) {
      loginError((r && r.msg) || '登录失败，请检查账号密码')
      return
    }
    const d = r.data
    const auth = {
      token: d.token,
      // 服务端 JWT 的 exp；解不出来为 0，交给 401 兜底
      expiresAt: jwtExpMs(d.token),
      userId: d.userId != null ? String(d.userId) : '',
      deptId: d.deptId != null ? String(d.deptId) : '',
      realName: d.realName || '',
      role: d.role || ''
    }
    authState.auth = auth
    saveAuth(auth)
    saveLastUser(u)
    await router.replace({ name: 'home' })
    toast('登录成功')
  } catch (e) {
    const msg = (e as Error).message
    // 过期清理由 http 层统一收尾（已跳登录页并提示），这里不再重复弹错误
    if (msg !== 'AUTH_EXPIRED') loginError(msg)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <section id="loginView">
    <button
      class="help-tips"
      type="button"
      aria-label="帮助说明"
      aria-haspopup="dialog"
      :aria-expanded="tipsOpen"
      @click="tipsOpen = true"
    >
      ?
    </button>
    <div class="card">
      <div class="title">
        <img class="logo" :src="base + 'logo.png'" alt="中流OA">
        <div class="lg-main">中流OA</div>
      </div>
      <form novalidate @submit.prevent="doLogin">
        <div>
          <div v-if="notice" class="notice" :class="notice.type">{{ notice.msg }}</div>
        </div>
        <div class="field">
          <input
            v-model="username"
            class="input"
            type="text"
            inputmode="text"
            autocomplete="username"
            placeholder="请输入手机号"
            aria-label="手机号"
          >
        </div>
        <div class="field">
          <input
            v-model="password"
            class="input"
            type="password"
            inputmode="text"
            autocomplete="current-password"
            placeholder="请输入密码"
            aria-label="密码"
          >
        </div>
        <button class="submit" type="submit" :disabled="busy">{{ busy ? '登录中…' : '登录' }}</button>
      </form>
    </div>

    <div v-if="tipsOpen" class="modal-mask" role="dialog" aria-modal="true" aria-labelledby="tipsTitle">
      <div class="modal">
        <h3 id="tipsTitle">关于本系统</h3>
        <div class="tip-row"><span class="tip-no">1</span><span>非官网出品，仅供内部交流使用</span></div>
        <div class="tip-row">
          <span class="tip-no">2</span>
          <span>登录成功后凭证仅保存在本机浏览器，不会上传到其他位置；有效期从登录时刻起算 12 小时，到期需重新登录。</span>
        </div>
        <div class="modal-btns" style="margin-top:18px">
          <button class="ok" type="button" @click="tipsOpen = false">我知道了</button>
        </div>
      </div>
    </div>
  </section>
</template>
