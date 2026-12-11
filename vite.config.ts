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
    sourcemap: false,
    rollupOptions: {
      output: {
        /* 产物文件名不带内容哈希，固定成 app.js / app.css。
           Pages 给 HTML 的缓存是 max-age=600：部署后 10 分钟内，老访客手里仍是旧 HTML，
           而旧 HTML 引的是上一版的哈希文件名——那些文件已经被本次部署删掉，等于白屏。
           固定名之后旧 HTML 也能取到新产物（同一套 API，壳子不变），最坏只是多用一会儿旧包。 */
        entryFileNames: 'assets/app.js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: (info) =>
          info.names?.some((n) => n.endsWith('.css')) ? 'assets/app.css' : 'assets/[name][extname]'
      }
    }
  },
  server: {
    host: true,
    port: 5173
  }
})
