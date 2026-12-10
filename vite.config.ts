import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

/* 站点发在 https://<owner>.github.io/zl-cms-h5/ 子路径下：
   base 不写死就会把 /assets/*.js 指到域名根，整站白屏。
   本地直接开 dist/index.html（file://）不在此覆盖范围，属预期。 */
export default defineConfig({
  base: '/zl-cms-h5/',
  plugins: [vue()],
  build: {
    // 主要入口是微信内置浏览器：目标压到 es2015，async/await 由 esbuild 降级，
    // 旧安卓 X5 不至于因为 ?? / ?. 之类语法直接白屏
    target: 'es2015',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false
  },
  server: {
    host: true,
    port: 5173
  }
})
