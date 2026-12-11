<script setup lang="ts">
import { notices } from '../lib/notices'

/* 旧版 #noticeArea 的等价物：位于主视图最上方、随页面滚动，空时高度为 0。
   保留这个 id 是刻意的——旧样式表按 .notice 写，但对照脚本和排查都按 id 认位置。 */
</script>

<template>
  <div id="noticeArea">
    <div v-for="(n, k) in notices" :key="k" class="notice" :class="n.type">{{ n.msg }}</div>
  </div>
</template>
