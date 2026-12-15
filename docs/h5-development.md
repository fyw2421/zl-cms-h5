# 工程说明（Vite + Vue 3 + TypeScript）

面向维护者。给使用者看的说明在 [`../README.md`](../README.md)。

公司 CMS（zl-cms）的 PC Web 端没有适配手机，用手机浏览器打开时表格挤、按钮小、几乎没法填。这个项目把日志、研发与「我的地盘」几个模块抽出来，做成一个**独立的前端单页应用**，直接调用 PC 端同一套后端接口，在手机上完成登录、看日志、写日志、提交部门日志、新增与编辑 Bug，并只读地查需求/任务。

项目最初是一个自包含的单文件 HTML（`zl-cms-h5.html`，8246 行），现已完整迁到 Vite + Vue 3 + TypeScript，**发布物是 `dist/`**。旧单文件已从仓库移除，冻结留档在本地 `reference/legacy/`（该目录 gitignore，不入库不发布），它同时是 `parity:visual` 的旧侧基线——**勿改勿删**，需要核对旧行为时读它。

**它不是纯离线应用**：页面可以由 GitHub Pages 发布成网址在线访问，也可以在开发期用 Vite 开发服/预览服让同局域网手机访问，两条路都真实请求后端接口。区别只在于页面从哪里加载，以及登录态存在哪个域名下。

- 交付物：`dist/`（`index.html` + `assets/app.js` + `assets/app.css` + 图标），由 `npm run build` 现建
- 设计取向：375px 窄屏起步，≥768px 扩屏；正文 ≥14px、输入框 ≥16px，所有可点区域满足手指点击尺寸

## 页面与路由

首页把所有入口铺成一页（三张卡，12 格），点格进全屏子页，顶栏收起。

| 分组 | 入口 | hash | 说明 |
| --- | --- | --- | --- |
| 工作管理 | 日志 | `#/work/mine`、`#/work/dept` | 我的日志 / 部门日志，两页共用一条日期与部门筛选 |
| | 工作统计 | `#/work/stat` | 月 / 季 / 日期段三种时间模式，汇总卡 + 明细 |
| | 月度报表 | `#/work/msum`、`#/work/mdetail` | 汇总与明细合并为一张卡的两段 |
| 研发管理 | 需求管理 | `#/rd/require` | 全量列表，只读 |
| | 任务管理 | `#/rd/task` | 同上 |
| | Bug 管理 | `#/rd/bug` | 全量列表；新增/编辑走 `#/rd/bug/new`、`#/rd/bug/<id>/edit` |
| 我的地盘 | 我的部门任务 | `#/me/depttask` | 带 `deptId`，按部门隔离 |
| | 我的关注 | `#/me/focus` | 跨表聚合，8 个筛选条件 |
| | 我的需求 | `#/me/require` | |
| | 我的任务 | `#/me/task` | |
| | 我的Bug | `#/me/bug` | 编辑同 `#/me/bug/<id>/edit`，与研发页共用同一套表单 |
| | 我的反馈 | `#/me/problem` | 接口是 `/Feedback/`，页面名不叫「问题反馈」 |

## 运行方式

### 方式一：在线（GitHub Pages，日常推荐）

1. 手机浏览器直接打开 `https://fyw2421.github.io/zl-cms-h5/`，建议「添加到主屏幕」当作轻应用；
2. 登录态存于该域名的 localStorage，**有效期 12 小时**（服务端 JWT 的 `exp` 决定），过期需重新登录；本地另有 4 天闲置上限，但 12 小时总是先到；
3. **下拉刷新保持现场**：登录后会记住你选的日期、所在标签页（我的日志 / 部门日志）和查看部门，刷新页面仍在原处，不会跳回今天或「我的日志」；未登录、登录过期或退出登录时不保留，下次从今天 + 我的日志开始；
4. 页面本身是公网可访问的，但读日志、写日志、提交部门日志都要登录，鉴权在服务端。

部署细节、启用条件见下方「发布与部署」。

### 方式二：局域网（本地开发调试，改完即刷）

开发期反复改样式时，比每次等部署快得多：PC 上起 Vite 预览服或开发服，手机连**同一 WiFi** 直接访问，改完**手机刷新即可**看到效果。

```powershell
cd C:\Users\ShenLan-Wai\Desktop\tmp\zl-cms-h5
npm run build
npx vite preview --host 0.0.0.0 --port 8000
```

手机浏览器打开（IP 以本机实际联网网卡为准，下面是本机实测值）：

```
http://192.168.0.62:8000/zl-cms-h5/
```

- 地址里的 `/zl-cms-h5/` 是 `vite.config.ts` 的 `base`，漏了就 404；开发期也可以直接 `npm run dev -- --host` 走热更新，地址同样是 `/zl-cms-h5/`；
- 端口被占用就换一个（命令里的 `8000` 与访问地址里的端口同步改）；按 **Ctrl+C** 停止服务。
- 首次运行 Windows 防火墙可能弹窗，勾选「专用网络」并允许访问，否则手机连不上。
- 登录态按域名隔离：此地址与 Pages **互不相通**，首次打开需重新登录一次，属正常现象。
- 手机连不上时先确认在同一 WiFi、PC 防火墙已放行；页面停在「手机当前未联网」则查手机网络，停在「无法连接到服务器」则查服务是否启动、手机能否访问外网及后端白名单。

**前提：后端允许跨域。** 该 API 的 `OPTIONS` 预检实测返回 `204` 且带 `Access-Control-Allow-Origin: *`、`Access-Control-Allow-Headers: authorization,content-type`，因此 Pages 域名（`https://fyw2421.github.io`）与局域网地址（`http://192.168.x.x:8000`）都能直连。如果后端后续收紧 CORS，页面会停在「无法连接到服务器」（fetch 抛错但设备显示在线），需同步调整白名单。

### 方式三：本地工程（Vite 开发服 / 预览服）

```powershell
cd C:\Users\ShenLan-Wai\Desktop\tmp\zl-cms-h5
npm install          # 首次
npm run dev          # 开发服，改完热更新
npm run build        # 类型检查 + 产物到 dist/
npm run preview      # 预览 dist（地址带 base 前缀）
```

- **base 必须是 `/zl-cms-h5/`**（`vite.config.ts`），站点在仓库子路径下，漏了就是全站 404 白屏；
- 路由用 **hash 模式**：Pages 没有 SPA fallback，history 模式刷新子路径直接 404；hash 也保住了旧版 `#/rd/bug/12/edit` 这类深链写法；
- `%BASE_URL%` 引用 `public/` 下的图标，构建后地址固定为 `/zl-cms-h5/favicon.svg`，不带哈希——收藏栏记的就是这个 URL，换名等于让老用户重记一次；
- 打包产物的文件名也**固定**成 `assets/app.js`、`assets/app.css`（`vite.config.ts` 的 `rollupOptions.output`），不用 Vite 默认的内容哈希：Pages 给 HTML 的缓存是 `max-age=600`，部署后 10 分钟内老访客手里还是旧 HTML，而它引的哈希文件已被本次部署删掉，就是白屏。固定名让旧 HTML 也能取到新产物，最坏只是多用一会儿旧包；
- 样式暂用 `src/styles/legacy.css`（从旧文件原样抽出），保证迁移期视觉零漂移；迁完再按组件拆分，不要边迁边改样式；
- 迁移已完成：登录、路由、请求封装、登录态、**列表壳（研发 3 页 + 我的地盘 6 页的列表/筛选/分页）**、**六类详情页**、**Bug 新增/编辑（表单结构、校验、保存、删除、富文本工具栏与全屏、附件、本地草稿、添加备注）**、**日志（我的日志 + 部门日志：草稿、时段校验、工时确认、部门提交与锁定）**、**月度报表（汇总/明细、确认、导出、灯箱）**、**工作统计（按月/季度/日期段、排序、导出）**、**部门日志截图预览（canvas 绘制、灯箱、转发/复制/下载）**全部迁完，发布口径是 `dist/`。旧单文件已移出仓库（冻结留档在 `reference/legacy/`，也是对照脚本的旧侧基线），新增页面在 `src/router/index.ts` 补路由即可。
- 列表壳的三块配置全在 `src/features/lists.ts`：`LIST_FEATURES`（接口/hash/tab）、`MF_SCOPE`（每页有哪些筛选字段）、`MF_STATUS` 等词表。**加一个列表页只改配置**，不要复制组件；状态词表与红框规则（只给「紧急且未收尾」）也在同一个文件里，避免两处各写一套。
- 详情页字段清单在 `src/features/detail.ts` 的 `MINE_DETAIL_CFG`（六个入口共用，研发三页按 alias 复用「我的」那套）；富文本与 URL 白名单在 `src/lib/html.ts`（`sanitizeRich` / `safeUrl`），**任何要渲染服务端 HTML 的地方都必须过它**，不要再写一份正则。

  **标签正则里标签名后必须允许 `/`**：HTML 解析器把 `<a/href=…>`、`<img/src=x onerror=…>` 当普通标签（`/` 只是被忽略的分隔符），而正则若只认空白，这类写法会整个匹配不上、原串直出 —— 等于白洗一遍，`v-html` 拿到就能执行。属性提取同理，要用 `[\s/]href`。改这条必须跑一遍畸形样例（`<a/href=javascript:…>`、`<IMG/SRC=x ONERROR=…>`），断言输出里没有任何 `on*=` 与 `javascript:`。另注：实体编码方案（`href="jav&#x61;script:…"`）**打不穿**，因为出口统一过 `escapeHtml` 把 `&` 再转义一层，浏览器只解一层。
- Bug 表单的模型与提交口径在 `src/features/bug.ts`：`bugPayload` 是**整条记录克隆再改可编辑字段**（`UpdateBug` 是整体覆盖，少传 `createTime` 之类只读字段会把原值冲空），并删掉四个预计/本质工时与所有空值。表单里 ID 类字段一律走 `FormSelect` 的 `picked` 事件把名称同步回 `projectName` / `resolverName` 这类冗余字段，否则会提交「新 ID + 旧姓名」。描述编辑区是 `RichEditor`，写回前必过 `sanitizeRich`。
- 上传不能走 `api()`（那条通道固定发 JSON 且手写 Content-Type），统一用 `src/lib/upload.ts`：multipart、60 秒上限、401 与 `code:-2` 认过期、413/415 单独给话术；附件 ≤50MB、最多 10 个、29 项可执行/脚本 MIME 一律拒收，**别为了「方便」加白名单**。
- 本地草稿在 `src/features/bugDraft.ts`（键 `lw_h5_bug_draft_v1`，**常量只在这里定义**，`lib/auth.ts` 从这儿导入、登出按同一个键整份清理，别在两处各写一份字符串；按「用户 + 记录」隔离、7 天过期）：编辑态只比服务端 `modifyTime` 是否变了，不拿本机时钟跟服务端字符串比；已有草稿还没恢复/丢弃又编辑时按「这一项这次动没动」合并，否则空标题会把旧描述冲掉。
- 日志页在 `src/views/LogView.vue`（`#/work/mine`、`#/work/dept` 同一组件两个标签）。纯逻辑在 `src/features/log.ts`：状态词表、`baseFormFor`/`draftDirty`（草稿脏不脏的唯一判据）、`validateForm`（正文、5 分钟倍数、先后、交叉、当天结束不晚于现在）、`buildSubmitPayload`（`workTimeSlots` 拼成 `日期 HH:mm`，`userId`/`deptId` 必须是数字）。时间口径在 `src/lib/time.ts`，与旧单文件逐行一致，**不要在组件里另写一套取整/换算**。
- 日志草稿键是 `lw_h5_draft_<userId>|<date>|<提交部门|查看部门>`，400ms 防抖 + 离开页面同步落盘；切日期/提交部门前必须先 `flushDraft()`，`dimensionLoading` 期间只允许落「相对初始态为脏」的表单，否则会把旧内容写成新维度的草稿。业务缓存（`lw_h5_cache_<date>_<dept|all|mine_x>`）超 2MB 时按用途降级：`mine_` 只留自己那行并折叠 `isDeptSubmit`，部门视图不缓存。
- 部门日志提交后 `isDeptSubmit=1` 即全表只读：正文 `readonly`、时段换成 `.slot-ro` 文本块（点击给 toast）、按钮改陈述句「日志已锁定」；`editorOverlay` 的「完成」也必须按锁定态回滚，否则会绕过只读并落草稿。
- **子页全屏（收顶栏）统一在 `src/App.vue` 管**：`route.name` 不是 `home`/`login` 就给 `body` 加 `sub-screen`、把 `--topbar-h` 归零，首页则实测 `.topbar` 高度写回变量。旧样式表的 `body.sub-screen .topbar{display:none}`、`main` 内距与 `.sub-head{top:var(--topbar-h)}` 都挂在这两个量上——**页面不要自己加 `sub-screen`、也不要把 48px 写死**，否则返回条会悬空或顶栏收不干净。
- 月度报表在 `src/views/MonthReportView.vue`（`#/work/msum` 与 `#/work/mdetail` 同页两段，切段用 `router.replace`，返回键直接回首页）。纯逻辑在 `src/features/workreport.ts`：接口表、文件名、`validMonthView`（存储里 summary/detail 两份条件合并成一份）、`monthParams`、宽表判定 `isWideReport`。默认条件**从日志页当前日期与查看部门派生**，用户在报表里手改过就 `pinned`；报表部门列表与日志的可访问部门不同源（`/dept/GetDepts` vs `/Worklog/GetAccessibleDepartments`），列表里没有的部门不能硬塞。查看未确认报表要 `work:status` 权限：无权限且未确认时是 `blocked` 锁定态，权限校验失败重试一次后进 30s 冷却（`PERM_COOLDOWN_MS`），别改成每次进页都压两次 6s 超时。
- 报表灯箱是 `src/components/ReportLightbox.vue`：服务端 base64 PNG，双指缩放/拖动/双击/滚轮/方向键，返回键与 ✕ 行为一致——打开时 `history.pushState`，关闭走 `history.back()`，`popstate` 里才真正收起。保存按 data URL 的 MIME 解码成 Blob，别直接 `<a download>` 指 data URL（微信不认）。
- 工作统计在 `src/views/WorkStatView.vue`（`#/work/stat`）。三种查询方式最后都归一成 `startDate`/`endDate`（`wsRange`）：按月=当月 1 日到月末、按季度=季首到季末、按日期段=手填；`deptIds` 只在选了部门时传。排序是前端排（`sortWsRows`，姓名走 `localeCompare('zh-Hans-CN')`），再点同一项反向。**筛选控件变更不要再调 `wsState()`**——那会把刚选的值覆盖回默认（旧版是直接读控件值），只在进入页面派生默认值时调用一次。
- 日志页、月度报表、工作统计共用 `lw_h5_view_v1` 一只抽屉：读写一律走 `src/lib/viewState.ts` 的 `readViewState` / `patchViewState`（合并写）。谁都不许整体覆盖，否则会把别的页面的 `date` / `monthView` / `ws` 抹掉。
- 部门日志截图在 `src/features/logShot.ts`（纯绘制）+ `src/components/LogShotDialog.vue`（弹窗、灯箱、转发/复制/下载）。画布规格是 PC 端真机实测值（1130 宽、1000 表宽居中、列宽 60/100/80/630/130、表头 `#f5f5f5`/17px、正文 16px、行高 26/29、`\t` 按 8 字符制表位展开），**改动前先对照旧文件 `SHOT_*` 常量，别按眼睛调**。门槛是 `GET /Worklog/ConfirmDeptWorklogSubmit`（`deptId` 传字符串），返回真才允许预览；提交部门日志成功后自动开一次预览。
- 截图弹窗关闭即把画布置 0×0 并清掉 PNG/objectURL 缓存（常态 5–7MB，截断到 8000px 时可达 36MB）；同一份 Blob 在转发、复制、下载、灯箱之间复用。左钮按环境三态：支持文件分享→「转发」、桌面安全上下文→「复制截图」、否则隐藏；**移动端不给复制**（微信聊天框不收粘贴图片）。`Quark/UC/QQ` 浏览器的 `navigator.share` 是空壳，直接按不支持处理，另有 2.5 秒无响应兜底提示。

## 发布与部署（GitHub Pages）

- 部署方式：**GitHub Actions**（`.github/workflows/pages.yml`），只在 `push main` 或手动触发时运行；
- 产物：workflow 先 `npm ci` + `npm run build`（含 `vue-tsc` 类型检查），再把 `dist/` 整个装进 `_site/` 上传；head 里的 `<meta name="build" content="local">` 换成本次提交短 SHA。图标断言按带子路径的绝对地址（`href="/zl-cms-h5/favicon.svg"`），因为它由 `%BASE_URL%` 展开；`reference/`、`scripts/`、文档、`_backup/` 都不会被发布（`_backup/` 已在 gitignore，CI 里也拿不到）；
- 流水线自检：所有 action 钉到 commit SHA（防上游改行为）、`actionlint` 检查 workflow 本身、部署后用冒烟校验拉线上页面比对 `build` 标记（防止「部署显示成功、站点仍是旧包」的假绿）；
- 部署红了用 `scripts/deploy-retry.ps1` 重跑（`-List 5` 看最近几次、`-Latest` 重跑最新一次，需要 `GITHUB_TOKEN`），不要往 `main` 推空提交；
- 访问地址：`https://fyw2421.github.io/zl-cms-h5/`（根路径即页面，无需带文件名）；
- 前提：仓库 Settings → Pages → **Source 必须选 `GitHub Actions`**（不是 Deploy from a branch），否则部署步骤会因「Pages 站点未启用」失败。

## 接口契约

本页所有请求路径、参数、请求体字段与返回值含义，均与 PC 端一致，**不做二次定义**。

契约一律以 `reference/` 下的 PC 端源文件为准，现场检索获取即可；本文档不复述字段清单，避免接口调整后文档变成过期副本：

- `reference/bundle.js`：搜 `"/Worklog/` 可一次列出全部日志接口（`reference/worklog_component.js` 里没有任何接口路径，不要在那里找）；搜 `"/ProjectRequirement/`、`"/ProjectTask/`、`"/ProjectBug/`、`"/DeptTask/`、`"/Feedback/`、`"/Focus/` 可列出列表页接口；搜 `baseURL` 取基址与 axios 配置；**不要**用 `sft(` / `lft(` 这类压缩后的函数名当锚点，它们每次构建都会变。
- `reference/worklog_component.js`：未压缩、可读，用来核对字段名与表单规则（工时、状态、时间段、部门提交标记），不含路径。

判断本页实际在调哪些接口，直接看页面组件与 `src/api/` 里的调用点，字段名再到 `reference/` 的 PC 参考源交叉核对。

## 业务规则（日志）

- 工作状态：正常上班、全天请假、上午请假、下午请假四种，切换时自动调整时间段与文案；
- 时间段必须是 **5 分钟倍数**，开始早于结束，且互不交叉重复；
- 原生时间选择器（`step=300`）本身只能选 5 分钟倍数；手动键入或粘贴非整 5 分钟的值（如 `09:07`）时，页面**就近取整到 5 分钟**（`09:05`）并 toast 说明「已按 5 分钟调整为 09:05」，不静默改值；
- 工时由时间段自动累加（保留 1 位小数），不手工填写；
- 正常上班且工时为 0 时，弹二次确认（红色「仍要提交」），避免误提交空工时；
- **服务端规则（已实测）**：状态为「正常上班」时，工作日提交的工时不得少于 7 小时（服务端按时间段重算，不信客户端传的 `workHours`；6.9 小时被拒、7 小时整通过），否则返回 `正常工作日您选择的时间段小于7小时`；同样的时间段把状态改为请假类即可通过；
- **服务端规则（已实测）**：当天日志的结束时间不能晚于当前时间，否则返回 `工作时间段结束时间 ... 不能超过当前时间 ...`；页面对此在提交前校验；
- 请假类状态会自动带出默认时间段与文案，切回「正常上班」时恢复默认时段。
- **部门日志提交前先在本地判「还有人没交」**（不靠后端拒绝）：规则按日期类型分叉——**工作日**要求部门所有人当天都有日志（服务端原话见 PC 顶部提示条），**节假日/加班日**只要有一个人提交即可。日期类型取 PC 的日期配置接口 `GET /DateConfig/GetMonthDateConfigs/{year}/{month}`（`src/api/dateConfig.ts`，只回被人工改过的日子，没回的按「周一到周五工作日、周末节假日」与 PC 同一默认规则算，按月缓存、失败不缓存）：
  - 工作日 + 有人未提交 → 直接 toast 名单（最多列 3 人）并**不发请求**，`POST /Worklog/SaveDeptWorklog` 一定被拒，没必要跑一趟；
  - 节假日/加班日 + 有人未提交但已有一人提交 → 照常弹确认，弹窗里带一句「有一人提交即可」；
  - 节假日/加班日 + 一个都没提交 → toast 拦住（这种提交必被拒）；
  - **配置读不到（403 / 网络）时不硬拦**，退回「确认弹窗 + 警告一句」，否则法定假日会被当成工作日误拦。日期类型只用来决定提示口径，真正的裁判仍是服务端。

## 列表页：视图与筛选

研发三页与我的地盘六页共用一套列表壳（`#minePage`）、一套筛选卡（`#mineFilter`）和一张卡内的筛选渲染（`renderMineFilter`），字段按页显隐，配置在 `MF_SCOPE`。

**视图（queryType）**：只是「看哪一批数据」，不是筛选条件。它渲染成筛选卡第一行的一格「当前视图 ▾」，点开 `#vsSheet` 抽屉切换；不做成一排等宽胶囊——7 个四字选项在 375 以下每格放不下四个字，最后一个必被裁。切换后立刻重渲染视图名与「共 N 条」，不等接口。

**字段清单**（参数名逐项对照 PC 端实测）：

| 页面 | 条件 |
| --- | --- |
| 需求管理 | 关键词 / 状态 / 优先级 / 模块 / 审批状态 / 指派人 |
| 任务管理 | 关键词 / 状态 / 优先级 / 模块 / 指派人 |
| Bug 管理 | 关键词 / 状态 / 严重程度 / 优先级 / 模块 / 指派人 |
| 我的需求 | 状态 / 优先级 / 审批状态 |
| 我的任务、我的部门任务、我的Bug | 状态 / 优先级 |
| 我的反馈 | 状态 / 处理级别（走 `priority` 参数，语义不是优先级） |
| 我的关注 | 来源类型 / 关联方式 / 焦点 / 负责人 / 状态 / 优先级 / 起止日期 |

我的关注的参数名：`sourceType`（`ProjectRequirement` / `ProjectTask` / `ProjectBug` / `ProblemFeedback` / `DeptTask`）、`relationType`（`proposed` / `approval`）、`focusId`、`assigneeId`、`status`（`not_started` / `in_progress` / `completed` / `pending_approval`）、`priority`、`startDate` / `endDate`（`YYYY-MM-DD`）。焦点候选取自 `/Focus/GetFocusTree`（两层树，扁平化后二级缩进），该接口在 `/api/value/` 前缀下 404，必须走 `/api/Focus/GetFocusTree`。

**几个实现约束**：

- 指派人候选是 `/User/GetUsers` 全量（不是项目成员），用抽屉 + 姓名搜索，不用原生下拉；
- 选择器未选时显示维度名（`来源`/`关联`/`状态`/`负责人`/`开始`/`结束`），已选显示值；两档用 `.picker-val.is-empty` 区分深浅。**类名不能用 `empty`**：全局 `.empty` 是空态块的样式（`padding:34px 12px`），会把格子撑到 88 高；
- 关注页的四行在 `#mfFocusGroup` 内，父级 `#mineFilter` 的 flex gap 到不了它们，需要给 group 自己 `display:flex;flex-direction:column;gap:14px`。两处行距要一起改，否则关注页与研发页节奏不一致；
- 优先级只在「紧急 / 高」两档上色（`#c4342b` / `#8a5c07`，字重 600）；**红框（1px `#f56c6c`）只加在「紧急且未收尾」的卡片上**，判据是 `mineOpen()`——状态 tone 落在 `wait` / `run` 才算未收尾，状态缺失一律不催（反馈页的 `priority` 是处理级别，本就不该套这个框）。三个通道分工不重叠：**边框 = 现在该动手，标签字色 = 重要程度，状态胶囊 = 收尾与否**。改前红框有 77%–96% 落在已完成/已关闭的卡上（需求 22 条中 17 条、任务 22 条中 21 条、Bug 54 条中 53 条），等于在催已经做完的事；改后覆盖率 25.3%→5.7%、10.7%→0.5%、25.4%→0.5%。四档全染会让多数卡片带色，等于没有对比；PC 那套标签色当白底文字时对比度只有 2.19–2.90，读不清；
- 档位 class 用**映射后的中文值**（`MINE_PRIO_CLASS`）生成，不能用原始枚举——后端 `priority` 有字符串也有数字两种形态；
- **筛选的生命周期**：只在「列表 → 详情 → 返回」之间保留（同一次浏览没走完）；**回到首页即重置**——`switchTab()` 在 `isHome` 命中时清掉 `state.mine.filter` 与结果行，下次从首页点进来是未筛选全量。换 `kind`（我的任务 → 我的Bug）由 `enterMine` 自己清，刷新本就不持久化筛选，四处口径一致。理由：从首页点进来是「我要看某个东西」，带着上次条件进来会少看到记录，容易误以为数据变少了；详情返回则是同一次浏览，清掉反而打断。

### 返回不重查：内存快照 + 字典缓存（`src/features/listCache.ts`）

Vue 版的路由一离开就卸载组件，`rows / page / tab / filter` 跟着没，点进详情再返回等于整套重来（列表 + 模块树 1+N 串行 + 人员 1000 条）。这里按旧版 `state.mine` 的口径把状态提到模块级：

- **单槽快照**：只记最近一张列表。`openItem()` 先 `markReturn(kind)`，列表挂载时 `takeReturn(kind)` 命中才复用快照并**跳过列表请求**；从首页点进来没有这个标记，照旧重查——与 `switchTab()` 的「回首页即重置」一致。换 `kind` 时快照自然失效（单槽只认一个 kind）。
- **必失效的四类动作**：保存 Bug（`BugFormView`）、删除（`DetailView`）、详情页「刷新」、`purgeAuth()`（登出/过期，连字典一起清，避免换账号看到上一个账号的数据）。
- **字典缓存**（模块树 / 全量人员 / 焦点树）：跟着登录会话只取一次，且**后台加载不拦列表**——旧版 `loadMineModules` 也是不 await 的后台任务。
- **模块树限并发**：`fetchModules()` 是「1 次取项目 + 每项目一次 `GetModuleTree`」。这 N 次原来串行，项目多时后台要等 N 个 RTT；改成并发 4（`MODULE_CONCURRENCY`），结果按下标回填，**选项顺序与文案与串行逐字一致**（12 个项目实测下拉 37 项全等）。单个项目失败只丢它那一段，不牵连同批。
- **滚动不复原**：旧版返回也是回到顶部（实测两侧 `scrollY` 都是 0），这里保持同一口径，别单方面改成「返回原位置」。
- **详情首屏用列表那行顶**：`DetailView` 挂载时先 `readSnapshot(kind)` 找同 id 的行，命中就 `data`/`phase=ok` 直接出字，主记录请求在后台补正文与附件（`load({ keep: true })`）。只有点「刷新」才 `invalidate` 掉列表快照，避免一进详情就把缓存废掉。实测后端延迟 2s 时，标题可见 旧 2458ms / 新 341ms。
- **日志整表口径不变，首屏一页先出**：`LOG_PAGE_SIZE = 200`，`fetchLogs(date, deptId, onFirst)` 先用第 1 页渲染，「总人数/未填写」等统计随后台补页涨到整表值。**翻页偏移是「页码 × 页大小」，所有页必须同一个页大小**——曾经首屏 200、补页 1000，第二页直接从第 1000 条开始，450 条的部门被读成 200 条（已修）。450 条实测：3 次请求（200/200/50），最终总人数 450。
- **实测**（Playwright + 假接口，同一登录态/视口）：详情返回 旧版 0 请求 / 84–264 ms，新版 0 请求 / 57–94 ms，行数 10 →「加载更多」20 → 返回后仍 20；回首页再进同一列表两侧都 1 条列表请求；换列表两侧都只查列表本身。首次进入 Bug 管理 旧版 8 条（含日志预热）、新版 6 条，且字典请求排在列表之后并发发出，不再阻塞首屏。


## Bug 写能力（新增 / 编辑 / 删除 / 添加备注）

Bug 是手机端唯一可写的研发对象，能力面按 PC `BugManagement` 对齐，入口在列表页头部右上角的 `＋`（`#mineCreateBtn`，只给「Bug 管理」，「我的Bug」不显示）与详情页操作条（添加备注 / 删除 / 编辑）。新增入口原来占列表上方一行，移到 sticky 头部后既省一行、滑到列表深处也点得到；空态补「还没有 Bug，点右上角 ＋ 新增」引导。

- **路由**：`#/rd/bug/new`、`#/rd/bug/<id>/edit`；「我的Bug」同一套表单，路径换成 `#/me/bug/...`。表单页与列表页、详情页三者在 `switchTab()` 里互斥（`isForm` 命中时列表与详情都隐藏），离开表单会把 `state.mine.form.phase` 复位。
- **接口**：读 `/ProjectBug/GetBugById`；写 `/ProjectBug/CreateBug`、`/ProjectBug/UpdateBug`（均 POST 整体对象）、`/ProjectBug/DeleteBug`（**POST + query `id`**，不是 body）；备选 `/Remark/add`、`/Remark/lists`、`/Attachments/lists|file|image|delete`。
- **提交口径必须照 PC 抄**：先把整条记录克隆一份（不是从零拼字段，否则 `createTime`/`creatorId`/`testStatus` 这类只读字段会被整体覆盖冲空），改可编辑项，`delete` 掉 `resolveEstimatedHours`、`essentialHours`、`testEstimatedHours`、`testEssentialHours` 四个工时字段，再把 `''`/`null`/空数组的键删掉；附件只在选了文件时覆盖 `attachmentIds`（PC 原逻辑），未选保持原值。
- **字段可见性**：新建（`id` 为空）只显示标题/描述/附件、归属、属性三张卡；「流转」「测试」两张卡只在编辑态出现，默认折叠，标题右侧一行摘要（`激活 · 解决人` / `测试人`）。三张主卡**不写「必填/归属/属性」小标题**（必填只靠字段后的 `*` 表达），编号与标题字数收进「Bug 标题」同一行右侧，描述紧贴标题输入框——一屏尽量多显示字段。
- **校验**：标题 2–100 字、描述 ≤10 万字、产品必选；严重程度固定四档「轻微/一般/严重/致命」，与筛选器和 PC 规格一致——早前只在当前值为 `critical` 时补「致命」会导致切档后选不回来。
- **富文本**：`contenteditable` + 6 个动作（加粗 / 标题 / 行内代码 / 列表 / 链接 / 图片）。「标题」按钮对齐 PC 的 `正文/H1–H5` 下拉：点开是底部抽屉（`#headMask`），选完把当前块级别回显在按钮上（正文时显示「标题」），靠 `selectionchange` 里读 `queryCommandValue('formatBlock')` 维持；工具栏 `mousedown` 要 `preventDefault()`，否则一点就把编辑区焦点抢走；插入前用 `selectionchange` 记住的 Range 复位，没落过光标则追加到末尾。图片走 `/Attachments/image`（`fieldName=file`、≤10MB、`image/*`），插入的是 `https` 绝对地址。
- **详情渲染同步放开白名单**：`richText()` 不再拍平，改为 `sanitizeRich()` 白名单（`p/br/b/strong/i/em/u/s/h2/h3/h4/ul/ol/li/blockquote/code/pre/a/img/span/div`，属性只留 `href`/`src` 且过 `safeUrl`）。否则手机上加粗、加标题、插的截图在详情里全部消失——这是编辑功能上线的前置条件。
- **本地草稿**：`lw_h5_bug_draft_v1` 按「用户 + 记录」隔离，key 为 `u<userId>:id:<bugId>`，新建共用 `u<userId>:new` 一槽（新建表单天然只有一个，不生成随机 ID）；登出 `purgeAuth()` 直接删整份草稿，避免换账号看到上一个人的未保存正文。只存 `title/desc/descDirty/fields/baseModifyTime/updatedAt`（`fields` 含产品/模块/焦点/任务/严重程度/优先级/提出人/指派人/测试人/日期/流转测试标量**及对应展示名**），附件不入草稿；输入/工具栏改格式后 600ms 防抖写入，7 天过期。进页时 `bugDraftFind()` 只比较「`baseModifyTime` 是否等于当前服务端 `modifyTime`」——服务端真被改过才静默清掉，**不拿客户端时钟去比服务端字符串**（手机时钟慢或跨时区会误删有效草稿）；内容与当前一致也清掉。判定有效则在表单顶部出提示条 `#bfDraft`「检测到 MM-DD HH:mm 的未保存草稿 · 恢复/丢弃」。恢复要把 `descDirty/dirty` 置 true（否则保存时被服务端值覆盖），并按 `fields` 回填全部可编辑项与名称；丢弃用站内 `showConfirm` 弹层，超过 60 字二次确认。保存成功 `bugDraftClear()`、删 Bug 时 `bugDraftDrop(id)`；提示条没处理前继续输入不覆盖旧草稿，但 `bugDraftPut()` 会以 `baseFields` 为基线合并：本次没动过的字段保留旧草稿值，动过的才用当前值，避免「改个标题就把旧草稿的严重程度冲掉」。
- **返回与草稿的分工**：点「返回 / 取消」先同步 flush 一次草稿（`bugDraftPut()`，会合并尚未处理的旧草稿），写成功且 `attDirty` 为 false 时不再弹「返回后将丢失」，只 toast「已存本地草稿，返回后可恢复」；只有 localStorage 写失败（配额满）或本次动过附件（附件不入草稿）才弹确认，文案分别说清是「存储写入失败」和「附件未随 Bug 保存」。系统返回 / 滑动手势这类不经过按钮的离开，在组件卸载前也补落一次草稿（键用进页时钉下的 `draftKeySnap`，此时路由参数已经换成新页面了）；`leaveFlushed` 标记保证按钮路径不会重复写第二遍。
- **描述全屏编辑**：对齐「我的日志」的编辑体验，工具栏右端一个展开按钮（`#bfFsOpen`，`margin-left:auto` 顶到最右，不压在正文上，编辑区底部 padding 因此从 40px 收回 10px，多出约一行半的可视文字），点开给 `.mrt` 加 `is-fs` 把**同一个** DOM 拉满整屏（不复制节点，选中态和内容都还在）：顶部 `#bfFsCancel 取消 / #bfFsDone 完成`、底部「描述随表单保存」+ `#bfFsCount` 字数。打开时快照 `html/descDirty/dirty/descLive/scroll` 并锁 `body.overflow`，取消按快照回滚（半成品不写回表单），完成才写 `f.descLive`；ESC、路由切换（`closeAllOverlays`）都按「完成」收口。全屏层 z-index 55，低于底部抽屉（60），保证「标题」抽屉还能盖在上面；`loadMinePeople()` 的补绘加了全屏守卫，避免人员到齐时把正在编辑的 DOM 重画掉。
- **ID 与展示名同步**：`bugSyncField()` 在选产品/模块/焦点/任务/人员时，把 option 文本一并回填到 `projectName/moduleName/focusName/taskTitle/*Name`；切产品会清空模块/任务名称。原因是 `bugPayload()` 整条克隆，只改 ID 会提交「新 ID + 旧名称」。
- **附件**：`/Attachments/file?entityType=Bug[&objectId=]`，`fieldName=file`，单个 ≤50MB、最多 10 个，危险 MIME（可执行 / 脚本 / 压缩包里的 `x-msdownload` 等 29 项）前端先拦；`uploadForm()` 单独用 `FormData`，**不要手写 `Content-Type`**，超时 60 秒（移动网络上传比读接口慢）。
- **备注**：详情页底部抽屉，正文按纯文本落库（`<p>` 逐行包），提交后只刷新流转记录，不重拉整条详情。
- **删除**：走二次确认弹窗；成功后清列表缓存键、本地行与详情缓存，回到列表。
- **详情刷新**：详情页头部右侧 `#mdRefresh`（旋转箭头图标，与返回按钮同列宽保证标题居中），点击以 `keep` 模式重读当前 `GetBugById`——旧内容保留、只禁用按钮（`phase='refreshing'`），新数据回来才替换，失败保留旧内容并 toast「刷新失败，仍显示上次内容」，不会把眼前详情清成「正在读取…」；成功后清 `state.mine.lastKey`，退回列表会重查而不是继续显示旧标题/状态。不重置列表筛选与分页缓存。编辑页**不放刷新**——跟未保存改动/草稿冲突，读取失败已有 `#bfRetry` 兜底。
- **未做（PC 有）**：评分（`ScoreBug`/`ScoreTestBug`，需 `project:bug:score` 权限）、批量删除、`remark` 字段入口（PC 表单同样隐藏，实测 20 条全空）。

### 白名单的安全不变量有自动闸门

`scripts/check-sanitize.mjs`（`npm run check:sanitize`）守 `src/lib/html.ts` 的四条不变量：危险标签消失、事件属性消失、危险 scheme（`javascript:` / `vbscript:` / `data:text/html` / `data:image/svg+xml`）不能落进 `href`/`src`、正常富文本必须原样放行。当前 53 项，覆盖 F1 那批畸形写法（`<a/href=…>`、`<img/src=x onerror=…>`、标签名后换行）、实体编码 scheme、`safeUrl` 单测、以及「先剥标签后解实体」的顺序。CI 在 `npm run build` 之前跑它，红了不发布。

它存在的理由：这个文件 4 天里改过 5 次，而破了它的表现是存储型 XSS——画面上完全正常，`vue-tsc` 与 `parity:visual` 都抓不到。以前只有「人工手写样例跑一遍再删掉」。

反向验证过它确实会红：把标签正则的 `[\s/]` 改回 `\s`（即 F1 修复前的写法），4 项失败，`<a/href="javascript:alert(1)">` 原样吐出。改白名单/正则时先让它绿，再更新期望值；**不要为了让断言通过而放宽断言**。

已知不构成漏洞、但断言里锁住的形态：`href` 值里带 `>`（如 `data:text/html,<b>`）会提前截断标签正则（`[^>]*` 不认引号），结果是属性值被 `escapeHtml` 转成 `&quot;data:text/html,&lt;b`，当成相对路径、点下去不执行，只留一段畸形文本。要根治得让属性抽取尊重引号，属可选清理，不影响安全。

### 纯文本渲染：先剥标签，再解实体

`src/lib/html.ts` 的 `stripTags()` 现在做两件事，顺序不能反：**先剥标签、再解 HTML 实体**。富文本存的是 HTML，剥完标签还剩 `&nbsp;` / `&amp;` / `&#39;`，不还原就会把「&nbsp;」原样显示给用户——PC 端存进来的空格几乎全是它，所以标题、列表卡、流转记录、备注都会中招，属于通用问题，别在组件里各写一份（`ListItemCard.vue` 原来那份本地 `stripTags` 已删，统一走 `lib/html`）。

口径细节：只解一遍（与浏览器解析一次一致），`&amp;lt;` 展开成字面量 `&lt;` 是**正确**结果，不是没修好；数字实体支持十进制与 `&#x`；代理区码点（`&#xD800;`）与超 `U+10FFFF` 的原样保留；未收录的命名实体原样保留。先剥标签后解实体的原因是 `&lt;b&gt;` 是用户真想看到的文字，先解就会被当标签剥掉。

### 流转记录：折叠但可展开

旧版把流转记录正文截到 120 字加省略号，**截断后没有任何出口**，再往下滚也只有省略号（详情页本身是正常滚动的，`.md-tl-x` 没有 `overflow` 限制）。现在超 120 字仍在末尾加「展开」，点开显示全文、再点「收起」还原；短于 120 字的条目**不渲染按钮**，版面与旧版逐像素一致（`parity:visual` 的 `focus-to-detail` 因此仍是 0.000%）。

展开状态按条目下标记在 `openRemarkIdx`，重拉列表（加备注后）即回到折叠，不跨会话记忆。展开内容仍是纯文本（段落换行保留），流记里的图片只显示「图 N」角标、不内嵌。

### 离开时落草稿：别用切走后的路由算键

`BugFormView.vue` 的草稿键**在 `load()` 时钉成 `draftKeySnap`**，`putDraft()` / `clearDraft()` 只用这份快照。原因：卸载兜底落盘发生在路由已经切走之后，此时 `mode` / `id` 是**新路由**的值——编辑 `#/rd/bug/123/edit` 时按系统返回，会算出 `mode='new'`，把内容写进「新建」槽，下次点新增 Bug 就弹出一份别人记录的草稿。旧版用 `state.mine.form` 自带 `kind/formId`，不存在这个坑，属于迁移时才会遇到的形态差异。

配套两条：`onBeforeUnmount` 里 `dirty && !leaveFlushed` 才补写一次（按钮路径 `leave()` 已同步写过，置 `leaveFlushed` 防重复）；富文本全屏点「取消」要连 `dirty` 一起回滚快照（编辑器取消时会先 emit 一次 `update:html`，页面已被标脏），回滚后若「什么都没改」则把防抖已写进去的半成品草稿删掉，否则用户取消的内容下次会以「未保存草稿」复活。

实测（Playwright + 假接口，390×844）：改动后 80ms 内后退 → 草稿落在 `u1:id:123`、写入 1 次；按钮返回 → 写入 1 次（无第二遍）；全屏输入 800ms（防抖已落盘）→ 取消 → 存储清空、标题与描述还原 → 返回阶段写入 0 次。


## 登录态与有效期

- 本地存储键：`lw_h5_auth_v1`（凭证）、`lw_h5_last_seen_v1`（最后使用时间）、`lw_h5_view_v1`（视图状态：日期 / 标签页 / 查看部门，刷新后恢复）、`lw_h5_last_user_v1`（上次登录的账号，见下条）、`lw_h5_draft_<userId>|<日期>|<提交部门>`（未提交草稿，见下节）；
- **只记账号，不记密码**：`lw_h5_last_user_v1` 存上次登录成功的账号，登录页进来预填到账号框、密码框留空（`autocomplete="username"/"current-password"` 让浏览器/钥匙串接管剩下的）。这个键**登出不清**（`purgeAuth()` 里刻意不删），清了功能就白做；注意它只存账号——账号在登录表单里本来就是明文，而密码任何情况下都不落盘（前端没有可信的密钥，加密等于明文，且共享手机场景下泄露是永久的）。「每天重登」的根治要动后端（refresh token 或滑动过期），不是在这存密码；
- token 是 JWT（HS256），payload **只带 `exp`，没有 `iat`**。实测有效期 **12 小时整，以登录时刻为起点**（两次登录分别剩 43 195 / 43 204 秒，差值即请求往返）。登录响应 `data` 只有 `token / loginLogId / userId / deptId / role / realName / permissions / menus / roles`，**没有任何时效字段**——所以页面自己解 `exp`（`jwtExpMs()`），登录成功时把毫秒时间戳作为 `expiresAt` 一并存进凭证；
- **过期是主动判定的**：`loadAuth()` 启动时、`api()` / `uploadForm()` / `apiBlob()` 每次请求前都先比 `expiresAt`，到点直接清凭证回登录页并提示「登录有效期已过（12 小时）」，不等某个请求吃 401。解不出来时（非 JWT、`TextDecoder` 不可用）`expiresAt` 为 0，退化为原来的 401 被动发现，不影响可用凭证；
- **快到期提醒**：进页面时剩余 ≤5 分钟，toast「登录将在 N 分钟后到期，请及时保存」；按本次 `exp` 在 sessionStorage 去重，同一张票据只弹一次；
- 后果：12 小时跨不过一夜，**每日至少重登一次，与使用频率无关**。这不是本地逻辑造成的，PC 端同一个登录接口同样如此。后端没有 refresh 接口（`reference/bundle.js` 里搜不到 RefreshToken / Renew），前端无法静默续期；
- 失效与无权限分开处理：身份失效（HTTP 401 → `AUTH_EXPIRED`）→ 清除凭证、回登录页，提示「登录已过期，请重新登录」；无权限 → 只提示，不动登录态；
- 本地另有一道闲置兜底：`IDLE_LIMIT_MS = 4 天`，判据是「最后一次使用 + 4 天」，启动时与每个请求前判定。**这道兜底实际不会先触发**——服务端 12 小时就判死，保留它只是为后端将来调长有效期时仍有一道本地上限；
- 手动「退出登录」会一并清除凭证、时间戳与视图状态，但**不清除未提交草稿**（见下节），也**不清除记住的账号**（`lw_h5_last_user_v1`）。

## 缓存与断网

页面不是离线应用，缓存只覆盖**读取侧**，写日志/提交始终需要联网：

- 缓存键前缀 `lw_h5_cache_`，按「日期 + 部门」缓存日志数据，存于当前页面的 localStorage；
- **网络故障分层提示**：连不上后端时，部门列表 / 我的日志 / 部门日志可能同时失败，页面只显示一条统一提示（不再每个接口各弹一条），但会按能判定的原因给出不同文案：

  | 原因 | 判定依据 | 提示 |
  | --- | --- | --- |
  | `http5xx` | 响应状态 ≥ 500（在解析 body 前拦下，502 返回 HTML 也能命中） | 服务器暂时故障 |
  | `timeout` | 自己的 `AbortController` 超时（15 秒） | 服务器响应超时，可能正在维护或网络很慢 |
  | `offline` | fetch 抛错且 `navigator.onLine === false` | 手机当前未联网，请检查网络后刷新 |
  | `unreachable` | fetch 抛错但设备显示在线 | 无法连接到服务器（服务未启动或网络异常） |

  四条文案都带「仅显示本机缓存，仅供查看」。**这四句只在 `src/lib/notices.ts` 的 `NET_MSGS` 里写一份**：提示条与 `ApiError.message` 共用，`http.ts` 直接引用（`notices` 对 `http` 只有 type import，编译后消失，不构成环）。写请求另有一套 `NET_MSGS_WRITE`（`http.ts`），不带「仅显示本机缓存」——保存/删除没有缓存可看，而且这句话会让人以为改动已落库。浏览器只抛 `Failed to fetch`，分不清服务未启动 / DNS 失败 / CORS 被拒，所以这一类只能笼统提示；`navigator.onLine` 在「连着 WiFi 但没外网」时仍为 true，也不百分百准。并发请求按 `http5xx > timeout > offline > unreachable` 合并，更具体的原因不会被后到的笼统提示覆盖。业务错误、权限错误仍按来源分别提示。任一读请求成功即自动撤销统一提示；
- 请求超时上限 15 秒（原 60 秒偏长）；超时文案里的秒数由 `API_TIMEOUT_MS` 自动带出，改常量即可；
- **日期即时可见**：筛选器日期与表单卡顶部「正在编辑 YYYY-MM-DD 的工作日志」在 `init()` 阶段就填充（`syncDateDisplay()`），不等 `bootstrap()` 的读请求。原来日期要等读请求回来才显示，离线时会空着十几秒，容易被误认为「没选定日期就写了内容」；现在离线也立刻看得到归属日期。日期仍然默认今天（或恢复上次选的日期），不要求手动确认；
- 请求失败时回落到缓存并显著提示「可能不是最新」；「我的日志」未成功读取时**禁用提交按钮**，避免把已存在的当天日志覆盖成空表单。缓存回落属于「未成功读取」：页面只回填表单供查看，提交按钮保持置灰、状态胶囊与草稿提示条都隐藏（本地草稿不删，联网刷新后仍会按正常规则恢复），提示语改为「仅供查看；请联网刷新后再提交」；
- 绑定部门的账号下，「我的日志」与部门日志是同一次请求，页面只请求一次并写两个键，不再重复拉取；
- 写日志页那枚「部门日志已提交 / 未提交」取自这次请求返回行上的 `isDeptSubmit`（任一行 =1 即已提交），**不额外调 `ConfirmDeptWorklogSubmit`**；它只是那一刻的快照，切日期或刷新会重新取。部门日志提交后**不允许撤销**，所以当天这个状态是终态，不需要也不应该在本地下结论；
- 缓存与草稿都按日期入键，**保留最近 7 天，并受 2MB 体积预算约束**：进页面只回收超期键，超预算时从最旧日期开始淘汰缓存（预算内不动，断网回退要用），草稿不计入预算也不被淘汰；本地空间写满时依次「回收过期键 → 让近期缓存让位」，仍失败才提示「本机存储已满」，不让草稿和登录态静默丢失；
- 离线文件与 Pages 是两套存储域，缓存不互通。

## 月度报表图的内存卫生

报表接口把整张图以 `data:image/png;base64` 塞在 JSON 里，一张 1200×440 的图 base64 后是原图的 1.33 倍，且**基64字符串长期挂在 JS 堆**（`<img src="data:…">` 和缓存里那份字符串）。看着不卡，但来回切部门/月份时旧图不会立刻回收，低端机峰值偏高。

现在的做法（`src/api/workreport.ts` + `MonthReportView.vue` + `ReportLightbox.vue`）：

- 解码后转 `Blob` 再 `URL.createObjectURL()`，只把 `blob:` 短地址交给 `<img>` 与缓存，**像素数据移出 JS 堆**；`atob` / `Blob` 任一环失败回落原 data URL，不因省内存把图弄丢；
- 三处释放：查询新月份前先 `releaseCache()` 撤掉旧地址、抓到「无权限」丢弃暂存图时撤掉、`onBeforeUnmount` 撤掉两种报表的地址；同一个 URL 被 `<img>` 引用期间不撤销（撤销后正在渲染的图会变空）；
- 灯箱「保存图片」跟着改：`blob:` 走 `fetch(src)` 取回 Blob 再下载，`data:` 分支保留原逻辑，两条路都验证过能下到 `月度考勤汇总_YYYY年M月.png`。

实测（Playwright + 假接口，造 1775KB 噪声 PNG 当报表图，切 6 个月份，CDP 强制 GC 后读 `performance.memory`）：

| 实现 | 首次加载后 | 切 6 次后 | 差值 |
| --- | --- | --- | --- |
| `data:` URL | 5579 KB | 5733 KB | +154 KB |
| `blob:` URL | 3223 KB | 3375 KB | +152 KB |

两边都不漏（GC 后基本持平），差异是**常驻占用低约 2.4MB**，正好是那张图的 base64 长度；真实报表图比噪声图小，省下的按同比例缩。所以这是「内存卫生」而非提速，别再当性能优化重复做一遍。

## 未提交草稿

写日志表单的改动会在本机自动保存，不动接口，也不上传：

- 键：`lw_h5_draft_<userId>|<日期>|<提交部门>`，按用户 / 日期 / 提交部门三维隔离；
- 写入：内容、状态、时间段变化后 400ms 防抖落盘；页面切后台或刷新（`pagehide` / `visibilitychange`）时同步落盘，所以输入后**立刻刷新也不丢**；
- 切日期、提交部门、查看部门之前先按旧维度落盘，避免 400ms 内的编辑既没进旧键、也没进新键；
- 恢复：**当天没有线上记录**时，草稿与服务端（即初始表单）有差异就自动恢复 —— 第一次写日志写到一半刷新不该丢；**当天已有线上记录**（提交过）时**不再自动恢复**，表单一律回到线上内容，未提交的改动挂成表单顶部的提示条「检测到 MM-DD HH:MM 保存的草稿 ｜ 取回草稿 ｜ 丢弃」，由用户决定去留。刷新/切后台命中的是本机旧副本的问题就此消失，胶囊也只在当前会话表达「改动未保存，提交后才会更新线上」；未读到服务端记录前胶囊与提示条都隐藏、提交按钮置灰，「加载中」不会被说成「未提交」；
- 脏判据：内容 / 工作状态 / 时间段任一异于服务端记录（无记录则异于初始态）。因此只改状态（如请假、内容为空）也会保住；内容清空且其余未改则删除草稿，刷新后不会复活已放弃的内容；
- 清除：仅当表单与服务端一致（含提交成功后、点「丢弃」后）才清该维度草稿；**退出登录不清草稿**（登回自己的号可继续填），下次登录成功会清理旧版无 userId 的孤立草稿键。

## 部门日志已提交后的只读态

提交部门当日已提交部门日志（`isDeptSubmit=1`）后，当天这条个人日志就定了，本机不再允许改：

- 只读范围：工作状态四段按钮、工作内容（`readOnly`，仍可选中复制）、工作时间段（原生 `time` 输入换成同尺寸文本块，不能点开选择器）、新增/删除时间段、全屏编辑、提交按钮；
- 提交按钮在锁定态不再是行动词，改写成「日志已锁定」（灰底 + `not-allowed`），因为此状态下什么都提交不了，写「提交日志 / 更新日志」会承诺做不到的事；
- 点任何一处都弹屏幕正中的提示「部门日志已提交，本日日志已锁定，不能再修改」（居中版 toast 用 `width:max-content`，否则 `left:50%` 的 shrink-to-fit 只给一半宽度，中文会折在「本日日 / 志已锁定」这种位置），表单底部常驻一行同文案的红字说明；部门日志提交后不可撤销，所以这里不给「先去撤销」这类走不通的指路；
- **不用 `disabled`**：`disabled` 的控件收不到点击事件，就没法给出提示，所以一律用「看起来禁用、仍可点」的做法（浅色 + `cursor:not-allowed`）；
- 只读期间不挂「取回草稿」提示条（草稿没有去处），旧草稿留在本机不清，等解除锁定后再说；`flushDraft` 也跳过，避免把草稿顺手删掉；
- 状态来源同上一节：`GetWorklogs` 返回行上的 `isDeptSubmit`，切日期/刷新重读；该状态当天不会回退（不可撤销）。

## 目录

```
zl-cms-h5/
├─ index.html                # Vue 工程入口（Vite 构建成 dist/）
├─ src/                      # 视图、组件、api、features、styles
├─ README.md                 # 给使用者看的说明
├─ AGENTS.md                 # 给 AI 代理的约定（分支与发布）
├─ docs/
│  └─ h5-development.md      # 本文件：工程口径（迁移期那两份实施方案已删，结论都并进来了）
├─ .github/workflows/
│  └─ pages.yml              # 发布到 GitHub Pages 的工作流
├─ scripts/
│  ├─ parity-visual.mjs      # 新旧逐像素对照（旧侧基线取 reference/legacy/ 冻结留档）
│  ├─ ensure-proxy.ps1       # 联网操作（push/pull）前的代理检查
│  └─ deploy-retry.ps1       # 重跑 Pages 部署（替代推空提交的重试方式）
├─ reference/                # 只读参考源，勿改；仅在本地，不入库
│  ├─ bundle.js              # PC 生产包：接口路径、axios 配置（契约依据）
│  ├─ worklog_component.js   # PC 组件源码：字段与表单规则
│  └─ legacy/                # 迁移前单文件的冻结留档：行为参考 + 对照脚本的旧侧基线，勿改勿删
```

图标只有 `public/favicon.svg`、`public/favicon.png`（外加登录页用的 `public/logo.png`）一份，仓库根不再放同名副本——那是单文件时代给 Pages 直接取的，迁到 Vite 后只会成为两份需要同步的重复文件。

## 已知限制

- **未实现**：撤销部门日志、日志页按姓名筛选（列表页已能按人筛：研发三页与「我的关注」的负责人都是全量人员抽屉 + 姓名搜索）；
- 部门日志截图预览/转发/下载已实现（Vue 版在 `LogShotDialog.vue`，不再依赖旧页面）：提交成功自动预览，已提交状态可随时打开；点图片或左上「预览」进入全屏灯箱放大（手机双指捏合/拖拽，桌面滚轮），点遮罩或 ✕ 退出；左钮按环境两档——**移动端（安卓 / iOS / 鸿蒙）只给「转发」（浏览器真支持文件分享时）或直接隐藏、只留「下载截图」**，复制到剪贴板在微信移动端贴不出来，不给假入口；**桌面端才显示「复制截图」**；夸克/UC/QQ 浏览器这类把 `navigator.share` 做成空壳（`canShare` 报 true 但点了不弹面板）的，一律降级为下载，其他浏览器另有 2.5 秒无响应兜底提示；移动端截图弹窗底部常驻一行提示「预览时，长按图片可尝试分享，不成功请用「下载截图」」——长按菜单是浏览器原生 UI，网页探测不到，所以只写「可尝试」并给下载兜底；
- **发布口径已切到 `dist/`**：`pages.yml` 先 `npm ci && npm run build`，再把 `dist/` 装进 `_site/`；旧单文件已移出仓库，不再发布也不参与构建。CI 里没有 `vite preview`，所以本地要模拟发布就 `npm run build` 后用 `npx vite preview --outDir _site` 起在 4180 看 `http://127.0.0.1:4180/zl-cms-h5/`；
- 登录接口的 4 位图形验证码字段在 PC 端也只做前端展示、不随请求发送，本页同样未做；
- 新增时间段与现有时间段冲突时只提示、不阻塞（与 PC 端行为保持一致）；
- 页面不发起任何后台轮询，数据仅在进入页面、切换日期/部门/视图、点查询后刷新;
- 单次读取的 `pageSize` 与 PC 端一致（1 万条）：「全部部门」视图下超过 1 万行仍会截断，统计卡与截图同步少人；
- 任一请求 15 秒无响应按超时处理（PC 端 axios 是 `timeout: 6e4`，本页按移动端体感缩短），按钮会复位并提示重试；部门列表读取失败会在页面顶部显著提示（未绑定部门的账号此时无法提交）。

## 维护提示

- **旧单文件冻结在 `reference/legacy/`**（gitignore，不入库不发布，勿改勿删）：新改动一律落在 `src/`；需要对照旧行为时读它，不要把它搬回仓库根；
- **卡片间距统一 4px**：首页 `#homeAll`、`#paneLog`、`#subPage`、`#wsPage`、`#minePage` 五个页面容器，以及日志页内部的 `.log-sheet`、`#paneWrite`、`#paneRead`，都用 `flex + gap:4px` 排卡，卡片自身的 `margin-bottom` 必须清零（`.card` 自带 14px，不清零就变成 18px；`.more-group` 原先是 12/9/14px 三套外边距，也已清零）。新增页面照此接入；**不要写 `#xxx:not([hidden]){display:block}` 这类规则**——它的特异性高于 `#xxx{display:flex}`，会让 `gap` 静默失效（统计页曾因此长期是 0px）；
- 改接口前先回到 `reference/bundle.js` 核对（搜 `"/Worklog/` 与 `baseURL`），字段名再到 `reference/worklog_component.js` 交叉印证，不要照本文档硬拼；
- 回归验证方式：先 `node --check` 校验脚本语法，再用无头浏览器渲染关键状态（登录校验提示、已加载可提交、未加载禁用、状态胶囊三态、零工时确认、部门日志三态）比对截图；草稿相关改动另需覆盖四个场景：清空内容后刷新不复活、只改状态（请假且内容为空）不丢、换账号不串、切日期/部门前落盘；
- **视觉/交互对不对，用新旧同屏对照验，不靠肉眼**：`npm run build` 起好 `npm run preview -- --port 4173 --strictPort`，另开终端跑 `npm run parity:visual`（`scripts/parity-visual.mjs`）。它把旧单文件（基线取 `reference/legacy/` 的冻结留档，没有才回落 `_backup/`；两处都缺就报错退出，不会静默跳过）和 `dist` 放在同一视口（390×844@2x，另有两张 320 窄屏）、同一登录态、同一套假接口下各截一张，逐像素算差异，覆盖 21 个画面（首页、登录、9 个列表面、3 种详情含关注页的 `pb2012` 形态、Bug 新增/编辑、日志两标签、统计、报表、320 窄屏两张）和 13 段交互（报表切明细、首页进日志、日志切部门、切换视图抽屉、指派人抽屉、关注页进详情并核对 hash、统计排序、部门日志截图弹窗、到期提醒含提示文案断言，以及 `err-list / err-log / err-stat / err-month` 四个 500 错误态），图落 `.parity-out/`。当前基线是**全部 0.000%**；改动后只要冒红，先看 `.parity-out/<page>-old.png` 与 `-new.png` 差在哪，不要用「差不多」放过。全量一轮约 110 秒（3 个 context 并行），改一处不必等全量：`npm run parity:visual -- --only=err-log,home` 只跑指定条目（几秒出结果，条目名见脚本里 `pages` / `states`）；`$env:PARITY_CONC=5` 可再压到约 75 秒。等待策略是「等信号」而不是死等毫秒（load → DOM 有高度 → `document.fonts.ready` → `networkidle` → 300ms 收尾），两侧同一套判据；**别为了快把它改回固定 `waitForTimeout`**——快照一旦早于渲染完成，0.000% 就成了运气。`err-stat` 那个错误态把 `/Worklog/GetAccessibleDepartments` 也一并打 500，是因为旧版启动时的后台预热会用这条接口给自己填上部门：通与不通会让截图变成「部门 88」或「全部部门」两种，不打掉这条，这个画面在旧版侧本身就是不确定的；
- **顶部通知条是全局的，别再往页内塞**：旧版 `#noticeArea` 在 `#mainView` 首子节点，Vue 版落在 `App.vue` 的 `<main>` 里、`RouterView` 之前（`src/components/NoticeArea.vue` + `src/lib/notices.ts`），槽位沿用旧名 `my/dept/depts/month/monthDepts/ws/storage/net`；网络类统一走 `setNetNotice()`（按 `http5xx > timeout > offline > unreachable` 取最严重一条），业务错误才落各自槽位；
- **但统计/报表/列表页的网络错误不挂统一离线条**：旧版这三个页面在任意路由启动时都会跑后台 `bootstrap()`（拉部门 + 日志），日志一读成功就 `clearNetNotice()`，刚挂上的离线条瞬即被撤，用户实际看到的是「页内错误卡、顶部干净」。Vue 没有后台预热，所以这几页只在业务错误时挂槽位，代码里都写了注释——这是复刻观感，不是漏实现。只有日志页（自身读失败）才保留离线条。对照脚本的 `err-list / err-stat / err-month / err-log` 四个错误态就是在守这条；
- **日志页底部红字提示要带 `class="hint"`**：旧版是 `<p class="hint" id="submitHint">`，`#submitHint` 给 12px 红色居中、`.hint` 给 `margin-top:6px`，两个一起才是旧观感；只留 id 会整体上移 6px（对照脚本 1.843% 就是它）；
- **统计页的默认部门必须能在已加载的部门列表里找到**：旧版 `renderDeptSelect` 是「列表里没有就落回全部部门」，部门接口挂掉时列表为空，下拉就停在「全部部门」。跟着登录绑定部门硬拼会显示成「部门 88」，`WorkStatView` 的 `defaultDeptId` 已按这条收口；
- 拼页面时注意旧样式的 id 作用域：报表与统计必须挂在 `#mainView` 下（否则 `.filters .field` 的 16px 下边距不被清零，筛选卡高 32px）；Bug 表单的卡片必须包一层 `#bfBody`（`#mineForm` 是 flex + `gap:4px`，少了这层每张卡之间多 4px）；「我的关注」筛选那四行必须留在 `#mfFocusGroup` 里（它的 `gap:14px` 只认这个层，摊平进 `#mineFilter` 会挤成 0，筛选卡矮 42px）；日志页要自带 `#mainView` 与 `#paneLog`。这几处都是对照脚本抓出来的，不是猜的；
- **「我的地盘」六页的 kind 是 `mine-*`，路由 domain 却是 `me`**：换算只走 `features/lists.ts` 的 `kindOf()`，别在页面里 `${domain}-${key}` 硬拼——早期就是这么拼的，六个页面查不到配置、静默回首页，而当时对照只测了 `rd/bug`，一直没暴露；
- **关注页详情的地址是 `#/me/focus/pb2012`**（源表前缀 `pt/pr/pb/dt` 拼在 id 前面，旧版 `parseDetail` 的口径），`?src=pb` 只作为兼容写法保留。新增跳转时按 path 形态生成，别再造第二种地址；
- 列表页改动另需覆盖：三页的 `queryType` 切换、条件与重置后的请求参数、窄屏 320 无横向溢出、空态文案是否跟着当前视图走；
- 修订前把当前版本复制进 `_backup/`（不存在就先建目录），保留可回退的上一版。

## 安全提示

- 凭证存在页面自己的 localStorage：`file://`、`fyw2421.github.io`、局域网 `http://192.168.x.x:8000` 三个域**互不相通**，走哪种方式都得各自登录一次。暴露窗口已被压到 12 小时（服务端 JWT 过期）+ 本地 4 天闲置上限，取先到者；如对安全要求更高，可改为 `sessionStorage`（代价是每次打开都要重新登录）；
- 草稿同样存在 localStorage，按域隔离之外再按用户 ID 隔离：同机换账号不会串看草稿，也不会把前一个人的内容以后一个人的名义提交（旧版无 userId 的草稿会在下次登录时清理）；
- 本页读取与提交工作日志、只读查看研发与「我的地盘」列表，不写其他 CMS 模块；请勿把带真实 token 的浏览器数据导出分享；
- 走 GitHub Pages 时页面本身公网可访问，但**没有任何人能在未登录的情况下读写数据**——接口鉴权在服务端。真正需要留意的暴露是接口地址公开，以及仓库若为 public，源码同样公开。
