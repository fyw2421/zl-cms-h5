<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

/* 详情页尚未迁移：列表已经能点，但不能装成「点开有内容」。
   这一页存在的唯一理由是把断掉的链路显式标出来，迁移完成后整页删掉，换成真实详情。 */
const route = useRoute()
const router = useRouter()

const kindLabel = computed(() => `${String(route.params.domain || '')}/${String(route.params.key || '')}`)

function goBack(): void {
  router.push({ name: 'list', params: { domain: route.params.domain, key: route.params.key } })
}
</script>

<template>
  <div id="mineDetail">
    <div class="sub-head">
      <button class="sub-back" type="button" aria-label="返回列表" @click="goBack">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <div class="sub-title">详情</div>
      <span class="sub-pad" aria-hidden="true"></span>
    </div>
    <div class="card">
      <p style="font-size:14px;color:var(--ink-2)">
        这一条（{{ kindLabel }} #{{ route.params.id }}）的详情页还在旧单文件里，本次迁移没包含。
      </p>
      <p style="font-size:13px;color:var(--ink-3);margin-top:10px">
        迁移完成前，请用旧版页面查看：<br>
        <code>zl-cms-h5.html</code> 的 {{ kindLabel }} 列表点进去即是。
      </p>
      <button class="submit" type="button" style="margin-top:16px" @click="goBack">返回列表</button>
    </div>
  </div>
</template>
