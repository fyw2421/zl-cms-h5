<script setup lang="ts">
import { authState } from '../lib/auth'

/* 迁移过渡期的首页占位：登录链路已经跑在 Vue 上，其余视图仍在旧单文件里。
   每迁完一个视图，这里就换成真实的入口格子，所以这一页是「进度看板」而不是最终形态。 */
const migrated = ['登录（/login）']
const pending = ['全部功能', '我的日志 / 部门日志', '看部门日志', '月度报表', '工作统计', '列表壳', '我的地盘详情', 'Bug 新增 / 编辑']
</script>

<template>
  <div id="paneHome">
    <div class="card">
      <h2 class="lg-main" style="font-size:18px;margin-bottom:6px">已登录</h2>
      <p style="color:var(--ink-2);font-size:14px">
        {{ authState.auth?.realName || '用户' }}<span v-if="authState.auth?.deptName"> · {{ authState.auth!.deptName }}</span>
      </p>
      <p style="color:var(--ink-3);font-size:13px;margin-top:10px">
        当前是 Vue 迁移的过渡版本：登录、路由、请求与登录态已迁完，业务视图仍在旧单文件
        <code>zl-cms-h5.html</code> 里，按视图逐个搬。
      </p>
    </div>

    <div class="card" style="margin-top:12px">
      <h3 style="font-size:15px;margin-bottom:8px">迁移进度</h3>
      <p style="font-size:13px;color:var(--ink-2)">已迁移：{{ migrated.join('、') }}</p>
      <p style="font-size:13px;color:var(--ink-3);margin-top:6px">待迁移：{{ pending.join('、') }}</p>
    </div>
  </div>
</template>
