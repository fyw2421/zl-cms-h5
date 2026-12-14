# AGENTS.md

本文件只记录分支与发布约定。运行方式、接口口径、页面结构与筛选实现见 `docs/h5-development.md`；`README.md` 是给使用者看的说明，不含工程细节。接口契约以 `reference/` 下的 PC 端参考源现场核对为准，本文件不复述。

## 分支

| 分支 | 角色 |
| --- | --- |
| `main` | **只放发布版本**。每次发布一个 squash 提交，历史即发布日志 |
| `develop` | 日常开发，保留完整提交历史 |

## 铁律

- **只在 `develop` 上提交，永不直接改 `main`。** 紧急修复也一样：在 `develop` 上改，或从 `main` 开 hotfix 分支、修完合回 `develop`。原因：squash 后 `main` 与 `develop` 的提交**内容相同但 SHA 不同**，git 认为它们无关；在 `main` 上直接提交会让下次 squash 冲突。
- **把 `main` 同步回 `develop` 这一步不能省。** `merge --squash` 不会在 `develop` 留下「已合并」记录，不回灌的话下次 squash 会把旧改动重新当成新改动而冲突。
- **改 `src/lib/html.ts` 的白名单/正则/剥标签顺序，必须先 `npm run check:sanitize` 绿。** 这套不变量破了就是存储型 XSS，画面上看不出来、类型检查和逐像素对比都抓不到；CI 在 `npm run build` 之前跑同一道闸门，红了不发布。断言失败时先判断是不是真漏洞——不要为了让断言通过去放宽断言。

## 发布流程

> 联网（pull / push）前先确认代理可用，国内直连 GitHub 不稳：
> ```bash
> pwsh -File scripts/ensure-proxy.ps1         # 端口不通会自动拉起 dev-sidecar
> $env:HTTPS_PROXY = 'http://127.0.0.1:31181'  # 脚本不改 git config，代理由环境变量传入
> $env:HTTP_PROXY  = $env:HTTPS_PROXY
> ```
> 端口在听**不等于**代理能用（上游节点没连上时 git 仍报 `Failed to connect to github.com port 443 via 127.0.0.1`），所以脚本会穿过代理发一次真实请求再判定。每段命令在独立 shell 里执行时，代理环境变量不会保留。

```bash
# 1. 切到 main 并同步远端
git checkout main
git pull origin main

# 2. 把 develop 的全部改动压缩成一个提交
git merge --squash develop

# 3. 提交（写清这次发布了什么）
git commit -m "Release: 合并 develop 功能至 v1.1.0"

# 4. 打附注 tag（-a 而非轻量 tag：含作者/日期/说明，push --follow-tags 能带上）
git tag -a v1.1.0 -m "v1.1.0"

# 5. 推送 main 与 tag（CI 只在 push main 时触发部署）
git push origin main
git push origin v1.1.0

# 6. ★ 关键：把 main 同步回 develop，否则下次发布会冲突
git checkout develop
git merge main
git push origin develop
```

**tag 格式**：`vX.Y.Z`，附注 tag。首个是 `v1.0.0`。

## 部署失败排查

`.github/workflows/pages.yml` 的 action 已**钉到 commit SHA**（注释里留版本号），失败面收敛到权限/配置/平台三类。`Deploy` 步骤红时按顺序查：

1. 先看该 run 的 **Annotations**，别直接重推。
2. 报 `No artifacts named "github-pages" were found for this workflow run` → 查 `permissions` 是否含 `actions: read`（缺它时 `deploy-pages` 读不到 artifact 元数据），再查 artifact 名是否为 `github-pages`。
3. 报 workflow 语法/未知输入 → 先看 `Lint workflows`（actionlint）那一步的输出。
4. 报 `Smoke check` 红 → `Deploy` 已成功，只是线上 `build` 标记在 12 分钟内没切到本次 SHA。注意 **GitHub Pages 的 HTML 带 `cache-control: max-age=600`（缓存 10 分钟）**，刚部署完 10 分钟内刷到旧页面是正常的：手动刷 `https://fyw2421.github.io/zl-cms-h5/?t=<随机>` 看标记，已是新 SHA 就是假红，重跑即可；过了 10 分钟仍是旧 SHA 才需要查 Pages 部署状态。
5. 确认是 GitHub 平台故障（`githubstatus.com` 有对应 incident）→ 等恢复后重跑。

**重试用 `scripts/deploy-retry.ps1`，不要往 `main` 推空提交**（那样会永久写进发布历史）：

```powershell
$env:GITHUB_TOKEN = 'ghp_...'        # classic token，勾 repo（Actions read & write）
pwsh -File scripts/deploy-retry.ps1 -List 5      # 先看最近几次
pwsh -File scripts/deploy-retry.ps1 -Latest     # 重跑最新一次
```

`workflow_dispatch` 也在，Actions 页面点 `Re-run all jobs` 等价。

## 发布物范围

- **发布物是 `dist/`**：`index.html`、`src/`、`public/`、`vite.config.ts`、`tsconfig.json`、`package.json`、`package-lock.json` 与站点图标入库；`node_modules/`、`dist/`、`_site/` 不入库（CI 现建，`npm ci` 靠 lockfile）。旧单文件（`zl-cms-h5.html`）**已移出仓库**，冻结留档在本地 `reference/legacy/`（gitignore，不入库不发布，`parity:visual` 的旧侧基线优先取它，`_backup/` 兜底）；所有改动只落在 Vue 侧。
- 推送 `main` 会触发 `.github/workflows/pages.yml` 发布到 GitHub Pages（前提：仓库 Settings → Pages 的 Source 已设为 `GitHub Actions`）。该 workflow 先 `npm ci && npm run build`（含 `vue-tsc` 类型检查），再把 `dist/` 整个装进 `_site/`，把 head 里的 `<meta name="build" content="local">` 换成本次提交短 SHA（部署后冒烟校验按它判线上版本）。`_site` 里只放构建产物，不要再往里塞别的文件。
- 改 `pages.yml` 的装配步骤时同步三处断言：build 标记替换、`href="/zl-cms-h5/favicon.svg"`（`%BASE_URL%` 展开后的绝对地址，不是 `href="favicon.svg"`）、`_site/assets/*.js` 存在。漏改等于把部署打红，或者更糟——发出去一个白屏。
- **视觉/交互回归别靠肉眼**：`npm run build` + `npm run preview -- --port 4173 --strictPort` 起好后跑 `npm run parity:visual`，旧单文件与 `dist` 同视口逐像素对比（21 个画面 + 13 段交互，基线 0.000%，全量约 110 秒）；只改一处时用 `npm run parity:visual -- --only=<条目名>`，几秒出结果。冒红就按 `.parity-out/` 的成对截图定位。新加页面/交互时把对应条目补进 `scripts/parity-visual.mjs` 的 `pages` / `states`。

**图标为什么必须是文件而不是 data URI**：`data:` 形式的 icon 只在标签页临时渲染，不会写进浏览器的 favicon 库，收藏栏和历史记录于是退回字母占位块；iOS Safari 还完全不支持 SVG 图标。所以 `favicon.svg` / `favicon.png` 必须是能用 URL 下载到的真实文件，`index.html` 里用 `%BASE_URL%favicon.svg` 引用——Vite 展开成 `/zl-cms-h5/favicon.svg`；直接写 `/favicon.svg` 会 404。两个文件的几何坐标必须保持一致，改一个就同步改另一个。
