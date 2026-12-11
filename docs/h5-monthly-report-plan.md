# H5 月度报表实施方案

> 目标文件：`zl-cms-h5.html`（单文件，无构建；本方案撰写时名为 `zl-worklog.html`，2026-12-07 更名）。该单文件现已迁到 Vue 并移出仓库，冻结留档在本地 `reference/legacy/`，本文作为历史实施记录保留。
> 参照：PC 端 `Admin/monthly-work-report`、`Admin/work-status-statistics`
> 状态：已实现（2026-12-02）；待真机/真接口联调与账号回归
>
> **实施变更（以现行为准）**：本方案 §2 原设计是 `#/more/monthly-summary` 与
> `#/more/monthly-detail` **两个独立子页**（§3.2 当时按「两页共用一套骨架」来写）；
> 落地时合并为**同一张卡的两段**，进页后用分段器切换。
> 老链接 `#/work/mdetail` 仍可用，落到同一页的「明细」段。下方正文保留撰写时设计，不复改。

## 0. 决策摘要

| 事项 | 定论 |
| --- | --- |
| 入口形态 | 顶层第三个标签「更多功能」→ 功能中心列表 → 子页 |
| 子页形态 | 全屏子页，隐藏标签栏，顶部 `‹ 返回` 条 |
| 路由 | hash 路由，5 条规则 |
| 登录落点 | 登录成功一律进 `#/write`（我的日志） |
| 刷新 | 界面级状态，与现状一致：在哪个页面刷新就停在哪个页面，子页连筛选条件一起恢复 |
| 结果缓存 | 仅内存缓存（页面生命周期），不写 localStorage |
| 报表内容 | 服务端 PNG + 服务端 xlsx，前端只负责取参、展示、放大、下载 |

## 1. 目标与非目标

**目标**

1. 把月度考勤汇总、月度考勤明细接进 H5，数据与 PC 完全同源同权限。
2. 主路径（写日志 / 看部门日志）零改动，月度报表作为低频附加功能收进「更多功能」。
3. 新增功能只需在注册表加一行，不再动导航结构。

**非目标**

- 不重画报表表格（接口只给图片，没有逐格数据接口）。
- 不做报表数据的离线缓存、不做历史月份批量预取。
- 不改 PC 端任何接口与行为。

## 2. 信息架构与路由

```
[ 我的日志 ][ 部门日志 ][ 更多功能 ]
                        └─ #/more  功能中心
                             ├─ 月度考勤汇总        → #/more/monthly-summary
                             └─ 月度考勤明细（逐日） → #/more/monthly-detail
```

| hash | 视图 | 说明 |
| --- | --- | --- |
| `#/write` | 我的日志 | 默认值；空 hash、未知 hash、登录成功、登出都落这里 |
| `#/read` | 部门日志 | 现有逻辑不变 |
| `#/more` | 功能中心 | 列表页 |
| `#/more/monthly-summary` | 月度考勤汇总 | 子页 |
| `#/more/monthly-detail` | 月度考勤明细 | 子页 |

**跳转规则**

- **统一入口 `navigate(hash, mode, state)`**：所有主动跳转都走它，`mode='replace'` 用 `replaceState`、`mode='push'` 用 `pushState`，第三参数原样透传为 history state（replace 分支不传即 `null`，顺带清掉旧的 `subFrom`），改完 hash 再调 `route()`。**禁止任何地方直接调 `switchTab`**，否则 `state.route` 与实际视图错位（典型表现：从「部门日志」按返回键没反应）。现有两个标签监听器（3056–3057 行直接 `switchTab('write')`/`switchTab('read')`）必须改为 `navigate('#/write', 'replace')` / `navigate('#/read', 'replace')`
- 点标签栏：`navigate('#/xxx', 'replace')`，不堆历史（三个标签平级，返回键不在标签间跳）
- 点功能项：`navigate('#/more/xxx', 'push', {subFrom:'more'})`，产生一条带来源标记的历史；Android 返回键触发 `popstate` → `route()` 回功能中心
- 子页「返回」按钮：统一走 `backFromSub()`——`history.state.subFrom && history.length > 1` 时 `history.back()`（与返回键行为一致）；新标签直接打开时无来源标记，改用 `navigate('#/more', 'replace')`，避免 `back()` 直接退出站点。注意 Chrome/Safari **刷新会保留 `history.state`**，不能把「刷新」当成无来源标记
- 打开图片灯箱：`lbOpen = true` + `history.pushState({lb:1}, '')`（URL 不变）；关闭统一走 `closeReportLb()`（置 `lbOpen=false`、隐藏、`history.back()`）；`popstate` 用 `lbOpen` 布尔量判定：为真则关灯箱并 `return`（hash 未变、不重算路由），为假才走路由。`pushState` 本身不触发 `popstate`，且返回键落到的是子页那条 `state={subFrom:'more'}`，**读 `event.state.lb` 永远拿不到**，不能用它分流
- 登录成功 / 登出：`navigate('#/write', 'replace')`（第三参数留空 → 清掉旧的 `subFrom` state；先 `resetMonthState()`）

## 3. 页面规格

### 3.1 功能中心（`#paneMore`）

- 结构：卡内纵向列表，按分类分组（当前只有「报表」一组，分组标题可先不显示，留结构）
- 行规格：44×44 图标块（浅青底 + 主色描边图标）+ 标题 15px / 说明 12px 灰 + 右侧 `›`
- 数据源：注册表 `MORE_FEATURES`，不硬编码 DOM

```js
var MORE_FEATURES = [
  { key:'monthly-summary', title:'月度考勤汇总', desc:'按人汇总天数、工时、请假与餐补',
    hash:'#/more/monthly-summary', kind:'summary' },
  { key:'monthly-detail',  title:'月度考勤明细（逐日）', desc:'1–31 日逐日工时与加班餐补',
    hash:'#/more/monthly-detail',  kind:'detail' }
];
```

- 权限过滤：`perm` 字段缺省即所有人可见；将来有仅管理员功能在此声明
- 可选（P2）：行尾「待确认」小标签——进入功能中心时对本人部门当年当月查一次确认状态（1 个小请求），仅在 `permState==='yes' && status!==1` 时显示

### 3.2 子页骨架（汇总/明细共用一套）

两个子页 90% 相同，只差标题、取图接口、导出接口、图片展示策略，因此**只写一套 DOM**，用 `kind` 驱动：

```
#subPage
├─ .sub-head         ‹ 返回 | 标题（“月度考勤汇总”）      ← sticky 到 --topbar-h
├─ .card 筛选卡       部门 / 年份 / 月份 + [查询] [确认报表]
└─ .card 结果卡       标题 + 部门·年月 + [导出Excel]
                     ├─ 图片容器（fit / wide）
                     ├─ 提示行（点图放大 / 左右滑动）
                     └─ 图片信息 ｜ 生成时间
```

- 子页不做筛选卡粘顶（只有返回条粘顶），避免第二套 sticky 偏移计算
- 进入子页时隐藏 `.tabs` 与三个 pane，只显示 `#subPage`
- 两个子页的筛选条件各自独立记忆

**进入子页的默认行为**（切页与加载解耦，解决弱网点击无反应）：

1. `openFeature()` **立即切页**：显隐 + `navigate('#/more/xxx', 'push', {subFrom:'more'})` → `route()` → `switchTab()` 同步完成，UI 马上响应；卡体先渲染 `loading` 骨架（不空窗）。
2. 随后**异步** `await Promise.all([loadMonthDepts(), ensurePerms()])`，结果回来后校验 `state.route` 仍是当前子页（用户可能已按返回键离开），不匹配则丢弃。
3. 加载完成后按缓存 key 分流：
   - key 命中且缓存非 `pending` → 直接渲染内存缓存图，**不发请求**；
   - key 命中且缓存 `pending` → 直接出 `permError` 卡、复用暂存图，**不重新拉**；
   - key 未命中 → 自动 `queryMonth()` 一次（从 loading 骨架无缝衔接，不出现空白空窗）。
4. 刷新子页 = 内存缓存失效 → 必然走第 3 条「未命中自动查询」，与第 8 节「刷新后自动重查一次」一致。

### 3.3 结果区状态机

| 状态 | 触发条件 | 呈现 | 导出按钮 |
| --- | --- | --- | --- |
| `loading` | 查询发出 | 卡体「查询中…」 | 隐藏 |
| `ok` | 拿到 `imageData` | 图片 + 提示行 + 图片信息 | 可点 |
| `blocked` | 报表未确认 且 权限确定为无（`permState === 'no'`） | 锁图标 +「该月报表还未确认，无法查看」+ 说明 | 隐藏 |
| `permError` | 权限接口两次都失败（`permState === 'unknown'`） | 「权限校验失败，请重试」+ 重试按钮 | 隐藏 |
| `empty` | 接口 200 但无图片 | 「没有查询到该月的报表数据」+ 重试 | 隐藏 |
| `error` | 网络 / 5xx / 业务 code≠0 | 顶部通知条 + 卡内重试 | 隐藏 |

关键点：**先把权限落定，再按确认状态与权限三态决定图怎么处置**。权限三态：`yes`（有 `work:status`）/ `no`（确定没有）/ `unknown`（两次尝试都失败、未定）。

**权限重试冷却**：落定 `unknown` 时写 `state.permRetryAt = Date.now() + 30000`。冷却期内 `ensurePerms()` 立即返回 `unknown`、**不再发权限请求**——只有点 `permError` 的重试按钮、或重新登录（`resetMonthState()` 清冷却）才强制重试。冷却只挡权限接口，**不挡查询本身**：冷却期照常查状态、拉图暂存；`status===1` 已确认的报表在冷却期正常渲染，不能因为冷却就挡住人人可看的图。

`queryMonth` 主线时序（只有一条主线、一个 loading）：

1. 置 `loading` → `await ensurePerms()`：已落定或**处于 30s 冷却期**则立即返回（冷却期按 `unknown` 走暂存分支）；未落定且不在冷却期则最多两次尝试（都算进同一次 loading），用单个 in-flight Promise 去重，防并发查询打两次权限接口；
2. 查 `GetWorkStatusConfirms` 得 `status`；
3. 分支：
   - `status===1`（已确认）或 `permState==='yes'` → 拉图并渲染 `ok`；
   - `permState==='no'` → `blocked`，不发图请求，省一次 87KB 文本传输；
   - **仅 `status===0 && permState==='unknown'`** → 拉图，结果存入 `state.monthCache[kind]` 带 `pending:true`，出 `permError`，**不渲染**（已确认的报表人人可看，不该暂存）；
4. 点 `permError` 的重试按钮 → **清冷却并强制**重新 `ensurePerms()`（绕过 30s 冷却），三种结果都要定义：
   - `yes`（或已确认）且缓存 key 仍匹配 → `pending=false`，**直接渲染暂存的图**（不重新拉）；
   - `no` → **丢弃暂存的图**（清 `img`/`meta`、保留 `status`），转 `blocked`，避免留一张永不渲染的 87KB 图且 `pending` 标志残留影响下次判断；
   - 仍 `unknown` → 保持 `permError`；
   - 缓存 key 不匹配（用户已切部门/年月）→ 直接丢弃暂存，走常规查询。

这样既不把有权限的人误挡在门外，也不会在未确认月份把图泄露给无权限的人（不依赖服务端 403 兜底，见第 4 节权限接口说明）。

### 3.4 图片查看

| 报表 | 图尺寸 | 卡内展示 | 灯箱 |
| --- | --- | --- | --- |
| 月度汇总 | 509×498 | `width:100%` 铺满卡宽 | 1:1，可放大 |
| 月度明细 | 2857×351 | 固定高 260px、原比例、横向滚动 | 1:1，左对齐，可拖动 |

判定方式：`width / height > 2` 即按「宽表」处理。

320px 实测定稿为 **260px**：320px 时 375×667 下页脚下沿 713px 超出首屏，降档后 653px，三档均可见（见第 11 节实测记录）。

灯箱手势参数：

- 初始 `scale`：常规图取 min(整图适配视口, 1)，保证 509×498 在 375px 屏能看全，再放大到 1:1 看细节；宽图固定 `1`（1:1 逐日可读），左边缘对齐 8px 并垂直居中
- 捏合缩放范围：常规图 `0.5 ~ 6`，宽图 `0.13 ~ 3`（下限按整图宽度适配 375px 视口算，先看全貌再放大逐日读）；以双指中心为锚点
- 双击在 `fit` 与 `fit×2.5` 之间切换（`fit = min(整图适配视口, 1)`；宽图 `fit` 即 1），以点击点为锚；不再写「1× ↔ 2.5×」——常规图初始是 0.7 左右的 fit，表述会歧义
- 单指拖动仅在图片超出视口时生效；边界留 24px 回弹余量
- 桌面端支持滚轮缩放（以光标为锚）+ 方向键平移
- 关闭：✕ / 点空白 / ESC / 返回键，全部走 `closeReportLb()`：置 `lbOpen=false` → 隐藏 → `history.back()`，保证历史与 UI 同步
- 顶部工具条：`保存图片`（base64 → Blob → `navigator.share({files})`）；不支持分享则新开 blob URL，让用户在预览页手动存。**不做长按**：灯箱是 `touch-action:none` + 自定义手势层，会吃掉系统长按菜单，且 base64 图在部分 iOS 版本不弹「存储图像」

### 3.5 导出 Excel

1. `GET` 导出接口，`responseType: blob`，超时 60s
2. 校验：先检查 blob 前两字节是否为 `PK`（合法 xlsx 魔数）；非 PK 时按文本解析 JSON，`code!==0` 抛业务错误（服务端错误也可能 200，原 `size<600` 判断会漏掉大体积错误页）
3. 文件名（按 `kind` 区分，与 PC 两个页面各自一致）：
   - `summary`：`${部门名}_${年}年${月}月工作统计.xlsx`
   - `detail`：`${部门名}_${年}年${月}月月度考勤明细.xlsx`
4. 保存顺序：
   - `navigator.canShare({files})` → 系统分享面板（微信/文件App 可存）
   - 否则 `<a download>` + `URL.createObjectURL`
   - iOS Safari 不认 `download`，会打开预览 → toast 提示「若未自动保存，请在预览页右上角存入『文件』」
5. 导出前守卫：`month.img` 为空或与当前筛选不匹配时提示「请先查询报表」；并复查一次确认状态（与 PC 导出前重新 `GetWorkStatusConfirms` 的行为一致）：
   - `permState === 'no'` → 「请先查询有报表数据再继续导出 Excel」（沿用 PC 文案）；
   - `permState === 'unknown'` → 「权限校验未完成，请稍后重试」；
   - 两种情况都拒绝导出，待权限落定后再放行。

## 4. 数据层

基址沿用 `API_BASE`，鉴权沿用 `Authorization: Bearer ${state.auth.token}`。

| 用途 | 方法与路径 | 参数 | 备注 |
| --- | --- | --- | --- |
| 部门列表 | GET `/dept/GetDepts` | `page=1&pageSize=1000` | PC 用全量部门，不是 `GetAccessibleDepartments` |
| 确认状态 | GET `/WorkReport/GetWorkStatusConfirms` | `deptId&year&month` | `data.status`：0 未确认 / 1 已确认 |
| 汇总图 | GET `/WorkReport/GetDepartmentMonthlySummaryImage` | 同上 | `data.imageData/imageFormat/width/height/fileSize/generatedAt` |
| 明细图 | GET `/WorkReport/GetCombinedDepartmentReportImage` | 同上 | 同上 |
| 确认报表 | POST `/WorkReport/ConfirmWorkStatus` | `{deptId, year, month, remark}` | `remark: '报表确认于 ' + new Date().toLocaleString('zh-CN')` |
| 汇总导出 | GET `/WorkReport/ExportDepartmentMonthlySummary` | `deptId&year&month` | blob |
| 明细导出 | GET `/WorkReport/ExportCombinedDepartmentReport` | 同上 | blob |
| 权限 | GET `/Value/GetCurrentPermissions` | — | 取 `data.permissions`（数组）；`work:status` 同时作为 `canConfirm` 与 `canViewUnconfirmed`（PC 端两者都等于 `hasPermission('work:status')`，不拆成两个权限），登录后取一次并缓存。**401 → `handleExpired` 且把 `permState` 复位 `unknown`**（否则重新登录后带着上一个用户的旧值）；失败时置 `permState='unknown'`、不写缓存，并自动重试一次；PC 取图是无条件发出的（`Promise.all([jen, nf])`），服务端 403 不能当唯一防线，所以 `unknown` 且未确认时图暂存不渲染 |

错误口径与现有页面一致：401 → `handleExpired`；5xx → 「服务器暂时故障」；离线/超时 → `setNetNotice`；业务错 → 顶部通知条。**例外：权限接口**（`/Value/GetCurrentPermissions`）的所有网络错（含超时）由 `ensurePerms()` 内部 catch 并只置 `permState='unknown'`，**不调 `setNetNotice`、不弹「网络异常，仅显示缓存」全局横幅**——权限慢不代表图也取不到，横幅会误导；401 仍走 `handleExpired`。这一点是必要的：`api()` 抛 `netError('timeout')`，只在权限调用处吞掉，其他地方的错误口径不变。

## 5. 状态与持久化

```js
// 只存筛选条件，不存结果
state.monthView = {
  summary: { deptId: '', year: 0, month: 0 },
  detail:  { deptId: '', year: 0, month: 0 }
};

// 内存缓存，页面生命周期内有效
state.monthCache = { summary: null, detail: null };  // { key, img, meta, status, pending }
state.permState = 'unknown';   // 'yes' | 'no' | 'unknown'；登录后 loadMonthPerms() 落定，失败重试一次仍失败保持 unknown
state.permRetryAt = 0;         // 权限重试冷却截止时间戳：落定 unknown 时写 now+30000，期内 ensurePerms 不再发请求；点重试 / resetMonthState 清零
state.route = '';              // 当前 route key，route() 幂等判据；初值必须是空，否则首屏 hash #/write 会被幂等短路、switchTab 与首屏渲染都不执行
// pending:true 表示图已取回但因权限 unknown 暂存不渲染；权限落定后 key 匹配才转 pending:false 渲染
```

- `STORE_VIEW` 从 `{date, tab, viewDeptId}` 扩为 `{date, tab, viewDeptId, monthView}`
- 读取时对 `monthView` 做逐字段校验（年份 4 位、月份 1–12、deptId 字符串），脏数据直接丢弃
- **不缓存图片**：单张 base64 约 87KB 文本，塞 localStorage 会挤占日志/截图缓存预算，且报表按月变化，收益低
- **内存缓存只在当前会话内有效**：刷新即失效（不写 localStorage），跨月（12-31 守到 01-01）不会自动过期，接受这一边界，不做时间维度校验
- **三处复位统一调 `resetMonthState()`**（`doLogout` / `handleExpired` / `doLogin` 成功）：清 `monthView`、`monthCache`（含 `pending` 暂存图）、`permState`（复位 `unknown`）、**`permRetryAt`（清 0、解除冷却）**、权限缓存。原因是 `handleExpired`（1034–1039 行）只清 auth、不碰月度状态，且 `doLogin` 成功后不经过 `doLogout`——否则「A 账号看过报表 → 401 过期 → B 账号登录 → 进月度汇总」会命中 `monthCache` 同 key 的旧图（串图），并可能继承上一用户的冷却期
- 登录成功：`resetMonthState()` → `navigate('#/write', 'replace')`，再取权限；即使上次停在子页也不恢复
- 登出：`resetMonthState()` → `navigate('#/write', 'replace')`

## 6. 代码改动清单

单文件改动，按插入点排列。

### 6.1 样式（`</style>` 前追加，约 80 行）

| 新增选择器 | 用途 |
| --- | --- |
| `.feat-list` `.feat-row` `.feat-ico` `.feat-txt` `.feat-arrow` | 功能中心列表 |
| `#subPage` `.sub-head` `.sub-back` `.sub-title` | 子页返回条 |
| `.month-filter` `.month-ym` `.month-actions` | 子页筛选卡（复用 `.picker-wrap`） |
| `.month-head` `.month-sub` `.month-export` | 结果卡卡头 |
| `.month-img-wrap.fit` / `.wide` `.month-tip` `.month-foot` | 图片与页脚 |
| `.month-noperm` | 未确认提示卡 |
| `.report-lb` `.report-lb-bar` | 报表灯箱（独立于现有 `.shot-lightbox`） |

### 6.2 结构

| 位置 | 改动 |
| --- | --- |
| `#mainView .tabs` | 追加 `<button id="tabMoreBtn">更多功能</button>` |
| `#paneRead` 之后 | 新增 `<div id="paneMore" hidden>`，内含 `#featList` |
| `#mainView` 内末尾 | 新增 `#subPage`（`.sub-head` + `#subBody`） |
| `.shot-lightbox` 之后 | 新增 `#reportLb`（工具条 + `<img id="reportLbImg">`） |

### 6.3 脚本

**新增模块**（放在 `function switchTab` 之前，便于共用工具函数）

| 函数 | 职责 |
| --- | --- |
| `apiBlob(path, params)` | 二进制请求 + 错误归一；**独立 60s 超时**，不复用 `api()` 的 15s（与 PC axios `timeout:6e4` 对齐） |
| `navigate(hash, mode, state)` | 唯一主动跳转入口：`mode='replace'`／`'push'` 对应两种 history 操作，**第三参数原样透传为 history state**（进子页传 `{subFrom:'more'}`，登录/登出不传即 `null`）；改完调 `route()`；所有标签与功能项都走它，禁止绕过 |
| `resetMonthState()` | 清 `monthView` / `monthCache`（含 `pending`） / `permState`（复位 `unknown`） / **`permRetryAt`（清 0）** / 权限缓存；`doLogout`、`handleExpired`、`doLogin` 成功三处共用 |
| `renderMoreList()` | 按注册表渲染功能中心 |
| `openFeature(kind)` / `closeFeature()` | 进入/离开子页：**进入时先同步切页 + 改 hash + 渲染 `loading` 骨架（不等网络，点击立即有反应）**，再异步 `await Promise.all([loadMonthDepts(), ensurePerms()])`（部门下拉填充、权限落定）；回来校验 `state.route` 仍是当前子页，不匹配丢弃；再按缓存 key 分流（命中直接渲染 / `pending` 出 `permError` / 未命中自动 `queryMonth`），详见 3.2 节；离开复位 |
| `monthState(kind)` | 取该子页的筛选状态，缺省用当年当月 + 本人部门 |
| `loadMonthDepts()` | 部门列表，取一次；失败时若 `state.auth.deptId` 非空则造兜底项 `{id, deptName:'我的部门'}`（`state.auth` 里**没有** deptName，不能用），若为空则不造假项、直接显示「未绑定部门，请联系管理员」；年份/月份照常可选，错误只上顶部通知条、不阻断筛选 |
| `ensurePerms(force)` | 权限单例：`permState !== 'unknown'` 立即返回；**`unknown` 且在 `permRetryAt` 冷却期内立即返回**（不传 `force` 时不发请求）；`force=true`（`permError` 重试按钮）清冷却并强制重试。未落定且不在冷却期则取一次、失败重试一次，两次都失败保持 `unknown` 并写 `permRetryAt = now+30000`。用单个 in-flight Promise 去重，并发调用只发一组请求。**两次都用 6s 短超时**（见 6.3 改造函数表 `api()` 的 `opts.timeoutMs`），最多 12s。**内部 catch 所有网络错（含超时），只置 `unknown`、不调 `setNetNotice`**；401 仍走 `handleExpired` |
| `loadMonthPerms()` | 首次/401 复位后调用 `ensurePerms()`，落 `yes`/`no`/`unknown` |
| `queryMonth(kind, force)` | 状态机主流程：先 `await ensurePerms()` 再查状态与取图（时序见 3.3 节，冷却期内 `ensurePerms` 立即返回 `unknown` 走暂存分支）；seq 令牌防竞态；`pending` 暂存图按 key 校验后落定 |
| `renderMonth()` | 按状态渲染卡头/卡体/页脚/按钮；**复用已挂载的 `<img>` 节点**：`src` 相同就不动 DOM（每次重建会重新解码 87KB data URL） |
| `confirmMonth()` | 二次确认 → POST → 成功后重查 |
| `exportMonth()` | blob 导出 + 保存 |
| `openReportLb(src, title)` / `closeReportLb()` | 打开（`lbOpen=true` + `pushState({lb:1})`）/ 关闭（`lbOpen=false` + 隐藏 + `history.back()`）灯箱，保证历史与 UI 同步 |
| `backFromSub()` | 子页返回：`history.state.subFrom && history.length > 1` 则 `back()`，否则 `navigate('#/more', 'replace')` |
| `route()` / `onHashChange()` | **幂等**：开头解析出的 key 与 `state.route` 相同则直接 `return`（否则关灯箱后那次 `popstate` 会重跑 `switchTab`、若渲染带「进入即 query」就多打一次接口）；不同则写 `state.route` 并单向调用 `switchTab`，禁止反向调用以免递归。`popstate` 先判 `lbOpen`（为真：关灯箱并 `return`，hash 未变不重算路由），为假才解析 hash 调 `route()` |

**改造既有函数**

| 函数 | 改动 |
| --- | --- |
| `api(method, path, opts)` | 增加 `opts.timeoutMs`（默认仍 `API_TIMEOUT_MS=15s`，现有调用行为不变）；权限请求传 `6000`，两次重试最多 12s，避免 15s×2=30s 全压在一次 loading 里。注意：`api()` 自身不弹横幅，横幅由调用方显式 `setNetNotice()` 触发（见第 4 节），权限调用方 `ensurePerms()` 不调它 |
| `switchTab(tab)` | 参数扩展为 route key；**只允许 `route()` 调用**，任何监听器/业务代码不得直接调；控制 3 个 pane + `#subPage` 与 `.tabs` 显隐（含子页隐藏标签栏，回主视图时恢复）；`state.tab` 只记 `write`/`read`，unknown/more/子页不写入。**`#filtersBar` 必须显式归位**：现有实现把它物理搬进 `#paneWrite .card` 或 `#paneRead .read-head`（3042–3044 行），more/子页分支下要把它搬回 `#paneWrite .card` 再隐藏，否则滞留在隐藏 pane 里，下次切回写日志位置错乱 |
| 标签监听器（3056–3057 行） | 两个 `addEventListener('click', ...)` 从直接 `switchTab('write')`/`switchTab('read')` 改为 `navigate('#/write','replace')`/`navigate('#/read','replace')`；第三个「更多功能」标签同理 |
| `init()` | 顺序固定：先恢复 `viewDeptId` → 解析 hash 定首屏（有登录态且 hash 指向子页时直接渲染子页，`state.tab` 保持 `write`）→ 再 `bootstrap()`；避免 `switchTab` 提前 `saveViewState` 覆盖恢复值。`state.route` 初值为空，保证首屏必过幂等判据 |
| `doLogin()` | 成功后 `resetMonthState()` → `navigate('#/write','replace')` → 重新取权限，不继承上一用户的值 |
| `doLogout()` | `resetMonthState()` → `navigate('#/write','replace')` |
| `handleExpired()` | 在现有 `state.auth=null` / `purgeAuth()` / `renderAuthState()` 之后加 `resetMonthState()`，清掉上一个账号可能残留的 `monthCache` 与权限状态 |
| `saveViewState()` / `loadViewState()` | 增加 `monthView` 字段与校验 |
| `keydown` 全局处理 | 最前面拦截灯箱 ESC（优先级高于现有 shotLightbox） |
| `syncStickyOffsets()` | 不改；子页返回条沿用 `--topbar-h`，子页不参与 `--read-h` 计算 |

## 7. 边界与细节

- **竞态**：每次查询自增 `seq`，返回时 `seq` 不匹配直接丢弃（快速切部门/月份时常见）
- **切部门不自动清图**：先置 `loading` 再拉数据，避免闪回空白
- **年份范围**：今年 −2 ~ 今年 +2，与 PC 一致
- **默认部门**：本人绑定部门；不在列表里则取第一个
- **确认报表按钮**：仅 `permState==='yes' && status===0` 时出现；`permState==='yes'` 即 `data.permissions.includes('work:status')`（与 PC 的 `canConfirm`/`canViewUnconfirmed` 同源，不引入第二个权限位），`unknown` 时隐藏；点前复查状态，已确认则提示「该报表已经确认，无需重复确认」
- **图片刷新时机**：确认成功后必须重查图片（未确认→已确认会解锁当前用户本来看不到的图）
- **返回键**：标签栏平级切换不堆历史，功能中心按返回键退出 H5（不回「我的日志」）；子页 → 功能中心走 `backFromSub()`；灯箱打开时先关灯箱
- **登录过期**：任一请求 401 → 现有 `handleExpired` 流程 + `resetMonthState()`（清 `monthCache` 防串图），重新登录后落 `#/write` 并重取权限
- **已评估不采纳**：把 `GetWorkStatusConfirms` 与取图改并发（对齐 PC 的 `Promise.all`）以省一个 RTT。图在权限未知时先取回虽能靠 `pending` 兜住，但会让状态机分叉、复杂度换一个 RTT 不划算；权限有缓存时现有串行实际只有两步。保持串行。
- **待实测项（不阻塞开工）**：服务端是否真的对无权限用户拦截取图，需用第二个无 `work:status` 的账号实测一次。当前按「服务端不拦」的保守设计实现（前端 `blocked` + `pending` 双保险）；即使实测证明服务端会拦，也**不简化 `blocked` 分支**——前端多一道判断不亏，简化反而把正确性押在服务端行为上

## 8. 验收清单

- [ ] 已有登录态时五个 hash 都能直达，未知 hash 落 `#/write`；未登录时访问子页 hash 先显示登录页，登录后回 `#/write`（不恢复子页）
- [ ] 登录成功一定停在「我的日志」，即使上次停在子页
- [ ] 刷新停在原处；子页刷新后恢复筛选条件并自动重查一次（图片不进 localStorage，缓存只在内存里）
- [ ] 首屏必渲染：`state.route` 初值为空，hash `#/write` 首帧不被幂等短路；三个标签点击都走 `navigate()`、无历史堆积；从「部门日志」按返回键有正确反应
- [ ] 子页返回键回功能中心、刷新/直达子页点「返回」不退出站点、功能中心返回键退出 H5；灯箱关闭后再次按返回键不误退页面
- [ ] `navigate` 第三参数生效：进子页的 history state 带 `{subFrom:'more'}`（而非空），`backFromSub()` 走 `history.back()` 分支；登录/登出后旧 `subFrom` 被 `null` 清除
- [ ] 子页返回条吸顶正常，滚动时不被顶栏压住
- [ ] 未确认 + 权限确定为无：出 `blocked` 提示卡，Network 面板无图片请求
- [ ] 权限接口失败（断网/5xx/超时）：用 6s 短超时、自动重试一次（累计≤12s）；有 `work:status` 的人仍能查到图（`pending` 暂存→重试点直接渲染、不重新拉图），两次都失败出 `permError` 提示与重试按钮，确认按钮保持隐藏；并发切换时权限接口只请求一组
- [ ] 权限失败后 30s 冷却：期间反复切部门/月份只查状态与拉图，Network 面板不再出现 `/GetCurrentPermissions`；点 `permError` 重试或重新登录才强制重试一次
- [ ] 冷却期内已确认报表仍正常拉图渲染（不被冷却挡住）；未确认 + `unknown` 仍拉图暂存出 `permError`
- [ ] 权限接口超时/失败不弹「网络异常，仅显示缓存」全局横幅；其他接口的离线提示不受影响
- [ ] `permError` 重试后落定 `no`：暂存图被丢弃（无 87KB 残留、`pending` 不残留），转 `blocked`
- [ ] 已确认报表在 `permState==='unknown'` 时正常拉图渲染、不进 `pending`；未确认 + `unknown` 才暂存
- [ ] 点击功能项后立即切页（不等网络）：弱网模拟权限 12s 时，子页与 loading 骨架立刻出现，不是点了没反应
- [ ] 进入子页默认行为：缓存 key 命中且非 `pending` → 直接渲染无图片请求；命中且 `pending` → 复用暂存图出 `permError`、不重拉；未命中 → 自动查询一次、loading 无空窗
- [ ] 加载期间按返回键离开子页：异步结果回来后不渲染、不报错（`state.route` 校验生效）
- [ ] 进入子页时部门下拉已填充（不空等）、权限已落定，再走查询
- [ ] 账号串图防护：A 账号看过报表 → 401 过期 → B 账号登录 → 进月度汇总，不显示 A 的旧图（`handleExpired` / `doLogin` 都调了 `resetMonthState()`）
- [ ] `renderMonth()` 复用 `<img>`：状态切换时 `src` 未变的图片节点不被重建（无重复解码）
- [ ] 有权限：确认报表 → 状态变已确认 → 图片自动出现
- [ ] 导出守卫：`no` 出「请先查询有报表数据再继续导出 Excel」，`unknown` 出「权限校验未完成，请稍后重试」
- [ ] 部门接口失败：`deptId` 非空时出现「我的部门」兜底项，`deptId` 为空时显示「未绑定部门，请联系管理员」；年月仍可选，顶部有错误提示但不阻断
- [ ] `route()` 幂等：关灯箱后那次 `popstate` 不触发第二次 `switchTab`，Network 面板无重复查询请求
- [ ] 导出得到合法 xlsx（`PK` 头）；汇总文件名 `${部门}_${年}年${月}月工作统计.xlsx`、明细文件名 `${部门}_${年}年${月}月月度考勤明细.xlsx`，与 PC 各自一致
- [ ] 明细图卡内可横滑、文字可读；灯箱可捏合、拖动、双击（`fit`↔`fit×2.5`）、分享保存／blob URL 兜底
- [ ] 灯箱打开时按返回键只关灯箱、不停在子页也不退出；关灯箱后再按返回键回功能中心；✕ / ESC 同样不留历史残留
- [ ] 从 more / 子页切回「我的日志」时 `#filtersBar` 位于 `#paneWrite .card` 首位，日期/部门筛选正常
- [ ] 320px 实测：三档视口下页脚均在首屏可见，否则按第 11 节降档复测并回填结论
- [ ] 弱网/断网/5xx 提示正确，可重试
- [ ] 375 / 390 / 768 三档宽度无溢出、无错位
- [ ] 无 console 报错；内联脚本 `node --check` 通过

## 9. 风险与取舍

> 修订记录（2026-12-02，两轮）：第一轮依据 PC 端 `reference/bundle.js` 与现有 `zl-worklog.html` 核对——① 返回键历史模型（标签 `replaceState` 不堆历史，子页返回 `backFromSub()`，功能中心按返回键退出 H5）；② 明细导出文件名按 PC 改为「月度考勤明细.xlsx」；③ 灯箱关闭 `closeReportLb()`；④ `canConfirm` / `canViewUnconfirmed` 同源 `work:status`；⑤ 导出 blob 用 `PK` 魔数校验并复查确认状态；⑥ 灯箱初始 scale 与缩放范围分常规图 / 宽图；⑦ `apiBlob` 独立 60s 超时；⑧ 工时重估。
>
> 第二轮依据接口实测复核——⑨ `popstate` 改用 `lbOpen` 布尔量（不能用 `event.state.lb`）；⑩ 权限三态 `yes`/`no`/`unknown`：失败重试一次，`unknown` 时图暂存不渲染，不依赖服务端 403 兜底；⑪ 部门失败兜底「我的部门」（`state.auth` 无 deptName）；⑫ `history.state` 刷新仍在，返回判定加 `history.length > 1`；⑬ `filtersBar` 在 `switchTab` 中显式归位；⑭ iOS 保存改分享 / blob URL，不承诺长按；⑮ 双击基准改 `fit`↔`fit×2.5`；⑯ 缓存注明会话内有效；⑰ 工时合计修正为 5.0h。
>
> 第三轮定死实现空隙——⑱ `route()` 幂等（`state.route` 判据），关灯箱后的 `popstate` 不重渲染；⑲ `queryMonth` 先 `await ensurePerms()`，单例 in-flight 去重，一个 loading 一条主线；⑳ 暂存落到 `state.monthCache[kind].pending`，按 key 校验、权限落定后**直接渲染暂存图**；㉑ 暂存限定 `status===0 && unknown`；㉒ `deptId` 为空不造假兜底项；㉓ 导出拒绝文案按 `no`/`unknown` 分开；㉔ 401 与重新登录都复位 `permState`；㉕ 服务端是否拦截取图列为待实测项，不简化前端防线。
>
> 第四轮首屏与账号边界——㉖ `state.route` 初值改空，防首屏幂等短路；㉗ 新增 `navigate()` 唯一跳转入口，两个标签监听器与 `backFromSub()` 都改走它，`switchTab` 只许 `route()` 调；㉘ 抽 `resetMonthState()` 供 `doLogout`/`handleExpired`/`doLogin` 三处共用，防跨账号串图；㉙ `permError` 重试落 `no` 时丢暂存图转 `blocked`；㉚ 子页进入先 `await Promise.all([loadMonthDepts(), ensurePerms()])`；㉛ `api()` 加 `opts.timeoutMs`，权限用 6s 短超时；㉜ `renderMonth()` 复用 `<img>` 节点；状态/图并发方案已评估不采纳（留痕）。
>
> 第五轮交互时序与冷却——㉝ `openFeature()` 改为**先同步切页渲染 loading、再异步加载**，弱网下点击立即有反应，回来校验 `state.route` 防离开后渲染；㉞ 子页进入默认行为写进 3.2 节：缓存 key 命中（含 `pending`）直接复用、未命中自动查询一次，与「刷新后自动重查」对齐；㉟ 权限 30s 冷却 `state.permRetryAt`：期内 `ensurePerms()` 不再发请求、只有点重试或重新登录强制重试，且冷却不挡查询与已确认报表；㊱ `ensurePerms(force)` 内部 catch 网络错、不调 `setNetNotice`，权限超时不弹全局离线横幅（401 例外仍走 `handleExpired`）；㊲ `navigate(hash, mode, state)` 第三参数透传 history state，进子页带 `{subFrom:'more'}`、登录/登出传 `null` 清旧 state，`resetMonthState()` 同步清冷却。

| 风险 | 影响 | 处置 |
| --- | --- | --- |
| 明细图 31 天必然要横滑 | 首次使用不知道能滑 | 卡内固定一行提示 + 灯箱入口 |
| 图片 87KB 文本/次 | 弱网 3–5s | 骨架屏 + seq 取消 + 先查状态跳过无权限拉图 |
| hash 路由改动面 | 可能影响现有 tab 恢复 | 路由只接管显隐，不动 pane 内部逻辑；回归第 8 节 |
| iOS 下载限制 | 导出体验不完整 | 分享优先 + 预览页提示文案 |
| 内存缓存 | 切走再回来看的是旧图 | key 含 部门/年/月/类型，换条件必重查 |

## 10. 实施顺序与工时

| 步骤 | 内容 | 预估 |
| --- | --- | --- |
| 1 | 样式 + 结构骨架（tab、pane、子页、灯箱 DOM） | 0.5h |
| 2 | 路由与登录落点（switchTab / init / doLogin / doLogout / viewState） | 0.5h |
| 3 | 子页数据层与状态机（部门、权限、确认状态、取图、确认、导出） | 1.5h |
| 4 | 灯箱手势（缩放/拖动/双击/pushState + `lbOpen` 历史同步） | 1h |
| 5 | 联调与回归（两个账号：有/无 `work:status`，含权限接口失败重试）+ 明细图 320px 三档实测 | 1.5h |
| — | 合计 | 0.5+0.5+1.5+1+1.5 = **约 5.0h** |

## 11. 已定事项

| # | 事项 | 结论 |
| --- | --- | --- |
| 1 | 刷新后的落点 | 界面级状态，与现状一致：哪个页面刷新就停在哪个页面，含子页与筛选条件；只有「登录成功 / 登出」强制回我的日志 |
| 2 | 明细卡内图片高度 | **260px（定稿）**：320px 在 375×667 下页脚出首屏，降档后三档均达标 |
| 3 | 功能中心快捷行 | 不做「上次查看」，功能中心只列注册表里的功能项 |

### 320px 的实测口径

三档视口（375×667、375×812、390×844）分别检查：明细图下沿、提示行、页脚「图片信息 / 生成时间」是否都在首屏内完整可见。

- 三档都可见 → 保留 320px
- 任一档被挤出首屏 → 降到 260px 复测；仍不达标再降到 240px
- 实测结论回填到本行，作为最终值

实测记录（2026-12-02，无头 Chromium，`--month-img-h` 取值对照，量页脚 `.month-foot` 下沿）：

| 视口 | 320px：页脚下沿 / 首屏 | 260px：页脚下沿 / 首屏 | 结论 |
| --- | --- | --- | --- |
| 375×667 | 713 / 667 ✗ | 653 / 667 ✓ | 320 出首屏 |
| 375×812 | 713 / 812 ✓ | 653 / 812 ✓ | — |
| 390×844 | 713 / 844 ✓ | 653 / 844 ✓ | — |

结论：**260px 定稿**（`#subPage{--month-img-h:260px}`）。图片仍是原比例横向滚动，逐日小字在灯箱 1:1 查看。
