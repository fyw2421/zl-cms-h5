# H5 Bug 编辑功能实施方案

面向维护者。目标：在手机上完成 PC 端「Bug 管理」的全部写操作，交互与字段口径一律以 `reference/bundle.js` 的 `BugManagement` 组件为准，不二次定义接口。本文撰写时目标文件是单文件版 `zl-cms-h5.html`（现已迁到 Vue，冻结留档在本地 `reference/legacy/`）。

## 0. 摘要

现状是「只读列表 + 只读详情」。本期把 PC 的三段式页面（列表 / 表单 / 详情）搬到手机上，新增一个**全屏编辑页**（`#/rd/bug/new`、`#/rd/bug/<id>/edit`），补齐新增、编辑、单条删除、附件、添加备注、评分。

手机端不做一比一复刻：字段按「必填 → 流转 → 测试」分组折叠，一次只展开一组；底部固定「取消 / 保存」。所有接口路径、参数名、枚举值、可见性规则与 PC 完全相同，差异只出现在排版与操作路径上，逐条列在第 2、5 节。

## 1. 范围

**P0（本期必做）**

- 新增 Bug（`CreateBug`）与编辑（`UpdateBug`）
- 单条删除（`DeleteBug`）
- 附件：上传、删除、预览/下载、10 个上限、50MB 上限、危险类型拦截
- 详情页「添加备注」（`/Remark/add`）+ 编辑页「备注」字段（`remark`）
- 编辑页字段：标题、描述、产品、模块、焦点、关联任务、严重程度、优先级、提出人、指派人、开始解决日期、测试人；编辑态额外放开状态、解决人、解决方案、解决日期、解决实际工时、关闭人、关闭日期、测试开始/截止日期、测试实际工时

**P1（紧随其后）**

- 评分 / 测试评分（`ScoreBug` / `ScoreTestBug`），受 `project:bug:score` 权限约束
- 批量删除（`BatchDeleteBugs`）+ 列表多选模式
- 编辑页内联「备注历史记录」（`/Remark/lists` 已在详情页实现，本期不重复）

**不做**

- 富文本完整工具栏（只保留加粗、插图、清格式三个动作，理由见第 8 节）
- 「我的Bug」页的新增与批量删除（PC 端这一页也没有，只有查看/编辑/删除/评分）
- 导出、抄送、@提醒等 PC 端不存在的功能

## 2. PC 能力 → H5 落点对照

| # | PC 操作 | PC 入口 | 接口 | H5 落点 | 期次 |
| --- | --- | --- | --- | --- | --- |
| 1 | 列表查询 | 筛选 + 查询/重置 | `GET /ProjectBug/GetBugs` | 已有（`MF_SCOPE['rd-bug']`） | 已完成 |
| 2 | 新增 | 列表页「新增Bug」 | `POST /ProjectBug/CreateBug` | 列表页右上「新增」→ 编辑页 | P0 |
| 3 | 编辑 | 行内「编辑」/ 详情「编辑」 | `GET /ProjectBug/GetBugById` + `POST /ProjectBug/UpdateBug` | 编辑页 | P0 |
| 4 | 删除 | 行内「删除」 | `POST /ProjectBug/DeleteBug` | 详情页底部「删除」 | P0 |
| 5 | 批量删除 | 勾选 + 「批量删除」 | `POST /ProjectBug/BatchDeleteBugs` | 列表长按进选择模式 | P1 |
| 6 | 查看 | 行内「查看」/ 点标题 | `GET /ProjectBug/GetBugById` | 已有详情页 | 已完成 |
| 7 | 附件 | 表单内上传 + 列表 | `POST /Attachments/file?entityType=Bug[&objectId=]`、`GET /Attachments/lists`、`POST /Attachments/delete` | 编辑页附件段 | P0 |
| 8 | 描述配图 | 富文本编辑器插图 | `POST /Attachments/image` | 富文本工具条「插入图片」 | P0 |
| 9 | 添加备注 | 详情页按钮 → 800px 弹窗 | `POST /Remark/add` | 详情页底部抽屉 | P0 |
| 10 | 备注历史 | 表单/详情内开关 | `GET /Remark/lists?entityType=Bug&entityId=` | 已有「流转记录」 | 已完成 |
| 11 | 评分 | 表单/详情「评分」 | `POST /ProjectBug/ScoreBug?bugId=` | 详情页底部抽屉 | P1 |
| 12 | 测试评分 | 表单/详情「测试评分」 | `POST /ProjectBug/ScoreTestBug?bugId=` | 详情页底部抽屉 | P1 |

## 3. 路由与视图改造

PC 的三个视图是**页内切换**，H5 沿用同样的三段式，而不是弹窗叠加：

```
#/rd/bug            → 列表（已有）
#/rd/bug/3563       → 详情（已有）
#/rd/bug/new        → 编辑页·新增（本期）
#/rd/bug/3563/edit  → 编辑页·编辑（本期）
```

改动点：

1. `parseDetail()` 现在只认 `#/(work|rd|me)/(view)/(前置两字母)?(id)`。扩展为两条正则：`#/rd/bug/new` 与 `#/rd/bug/<id>/edit`，返回 `{ kind:'rd-bug', mode:'new' }` / `{ kind:'rd-bug', mode:'edit', id }`。
2. `state.mine` 增加 `form` 子树：`{ mode:'', id:0, phase:'loading|ok|error', data:null, dirty:false, busy:false, err:'' }`；离开编辑页时清空，避免把上一条的脏数据带进下一条。
3. `switchTab()` 现有 `isList` / `isMd` 两态，再加 `isForm`。三态互斥：`isForm` 时 `#minePage` 与 `#mineDetail` 都隐藏，`#mineForm` 显示。
4. 历史栈：新增用 `push`，返回回列表；编辑从详情进用 `push`，返回回详情（`history.back()`），从列表行内进则回列表。与 PC 的「返回Bug列表 / 返回来源页」语义对齐。
5. 新增 DOM 容器 `#mineForm`，结构与 `#mineDetail` 同族（`sub-head` + 卡片序列 + 底部操作条），沿用 `#minePage/#mineDetail` 的 `gap:4px`、`.card{margin:0}` 约定。

## 4. 编辑页版面

```
┌ sub-head：← 新增Bug / 编辑Bug
├ 卡1 必填（默认展开）
│   标题（单行，100 字计数）
│   描述（富文本编辑区，min-height 140px）
│   附件（选择文件 / 已上传列表）
├ 卡2 归属（默认展开）
│   产品 ▾ → 模块 ▾ → 焦点 ▾ → 关联任务 ▾（逐级依赖）
├ 卡3 属性（默认展开）
│   严重程度 ▾  优先级 ▾
│   提出人 ▾  指派人 ▾  测试人 ▾
├ 卡4 流转（默认折叠，编辑态才出；标题右侧显示当前状态）
│   状态 ▾  解决人 ▾  解决方案 ▾
│   开始解决日期  解决日期  解决实际工时
│   关闭人 ▾  关闭日期
├ 卡5 测试（默认折叠，编辑态才出）
│   测试开始日期  测试截止日期  测试实际工时
├ 卡6 备注（默认折叠，编辑态才出）
│   备注（富文本，180px）
└ 固定底栏：取消 | 保存（保存中显示「保存中…」并禁用）
```

折叠的理由：PC 是 21 个字段的双栏桌面表单，375px 下真排下来要滚 3 屏以上，且「流转 / 测试」在新建时本来就不该出现。折叠卡标题右侧显示摘要（如「激活 · 未指派」「待测试」），不展开也能读出当前值。

选择器沿用现有 `.ws-pick` 族（灰块 + 右侧 ⌄ + 原生控件覆盖）；人员类（提出人/指派人/解决人/关闭人/测试人）候选是 `/User/GetUsers` 全量，复用已有 `psSheet` 抽屉 + 姓名搜索，**不要**在编辑页新起一套下拉。

## 5. 字段规格

| 字段（接口名） | 控件 | 新增可见 | 编辑可见 | 规则 / 默认值 |
| --- | --- | --- | --- | --- |
| `title` | 单行文本 | 是 | 是 | 必填，2–100 字 |
| `description` | 富文本 | 是 | 是 | 去标签后 ≤100000 字 |
| `projectId` | 选择 | 是 | 是 | 必选；变更时清空模块与关联任务并重拉 |
| `projectModuleId` | 树选择 | 是 | 是 | 产品为空时禁用；选中带负责人的模块且指派人空 → 自动填并 toast |
| `focusId` | 树选择（`/Focus/GetFocusTree`） | 是 | 是 | 可空 |
| `taskId` | 选择（该产品的任务） | 是 | 是 | 产品为空时禁用；`code - title` 作标签 |
| `severity` | 枚举 | 是 | 是 | 默认 `medium`；`low/medium/high/critical` |
| `priority` | 枚举 | 是 | 是 | 默认 `medium`；`low/medium/high/critical` |
| `proposerId` | 人员 | 是 | 是 | 默认当前用户 |
| `assigneeId` | 人员 | 是 | 是 | 可空 |
| `status` | 枚举 | **否** | 是 | 默认 `active`；`active/resolved/closed` |
| `resolverId` | 人员 | 否 | 是 | 可空 |
| `resolution` | 枚举 | 否 | 是 | 七值：`design_as_is/duplicate/external_cause/resolved/cannot_reproduce/postponed/wont_fix` |
| `startResolveDate` | 日期时间 | 是 | 是 | `YYYY-MM-DD HH:mm:ss` |
| `resolvedDate` | 日期时间 | 否 | 是 | 同上 |
| `resolveActualHours` | 数字（步进 0.5） | 否 | 是 | 0–1000，不得为负 |
| `closerId` | 人员 | 否 | 是 | 可空 |
| `closedDate` | 日期时间 | 否 | 是 | 同上 |
| `testerId` | 人员 | 是 | 是 | 可空 |
| `testStartDate` | 日期时间 | 否 | 是 | 同上 |
| `testDueDate` | 日期时间 | 否 | 是 | 同上 |
| `testActualHours` | 数字 | 否 | 是 | 0–1000 |
| `remark` | 富文本 | 否 | 是 | 去标签后 ≤100000 字 |
| `attachmentIds` | 附件 | 是 | 是 | 有新附件才带，否则不带 |
| `objectId` / `code` | — | 只读 | 只读 | 后端生成，随 `GetBugById` 回填 |

**不在表单里的四个工时**：`resolveEstimatedHours`、`essentialHours`、`testEstimatedHours`、`testEssentialHours` 由评分弹窗写入。PC 在提交前会把它们 `delete` 掉，H5 必须照做，否则会把评分结果以空值覆盖。

**`testStatus`**：PC 模型里有、表单里没有控件。H5 编辑保存时不主动传，依赖后端保持原值——这一点必须实测确认（见第 15 节）。

## 6. 校验

前端只做 PC 做过的那几条，其余交给后端原样回显 `msg`：

- 标题：`trim` 后 2–100 字，空值不允许提交
- 描述、备注：`stripTags` 后 ≤100000 字
- 产品必选；解决方案必须在七值内
- 两个实际工时 ≥0
- 日期统一按 `YYYY-MM-DD HH:mm:ss` 提交，`<input type="datetime-local">` 的 `T` 换成空格
- 状态与解决方案、解决日期之间 PC **没有**强校验，H5 同样不做硬拦截。可在状态选到 `resolved/closed` 而解决方案为空时给一次 `showConfirm`（「没填解决方案，仍要保存吗？」），用户确认后照发——这是 H5 增加的软提示，需在第 15 节确认是否保留。

## 7. 提交时序

1. 点「保存」→ 表单校验；不通过则滚到第一个错误字段并高亮
2. 组装 payload：取表单全量对象的深拷贝 → `delete` 四个预计/本质工时 → 有附件时写入 `attachmentIds` → 剔除 `''`、`null`、空数组
3. `POST /ProjectBug/UpdateBug`（有 `id`）或 `POST /ProjectBug/CreateBug`
4. 成功：`code === 0` → 作废列表缓存（`state.mine.lastKey = ''`）、就地重查当前页 → 跳转（见第 13 节的落地选择）
5. 失败：toast 后端 `msg`，保留全部输入，按钮复位，允许重试
6. 全程 `busy` 锁；`api()` 默认 15s 超时、401/403 已统一处理，不需要另写

新建成功后要把返回的 `id` / `objectId` 回填到表单，否则紧接着上传的附件没有挂载点（与 PC 的 `_.id` / `_.objectId` 回填逻辑一致）。

## 8. 富文本方案（本方案最关键的一处取舍）

现状：详情页 `richText()` 把 HTML 压成「段落 + 图片」，表格、颜色、标题层级全部丢弃。这是只读展示的取舍，直接拿来编辑会毁数据。

| 方案 | 做法 | 优点 | 问题 |
| --- | --- | --- | --- |
| A | `contenteditable` + 三个按钮（加粗 / 插图 / 清格式） | 单文件无依赖；原样载入已有 HTML，不动就能原样提交；PC 端显示正常 | 浏览器差异（iOS 光标、输入法组合）、粘贴卫生要自己处理 |
| B | `textarea` 编辑纯文本，提交时 `<br>` 拼 HTML | 实现最简单 | 打开就丢表格/图片/颜色，等于静默破坏历史数据 |
| C | 引入 wangEditor | 与 PC 一致 | 违反「单文件、无外部依赖、可离线打开」的硬约束 |

**推荐 A**，并加三条护栏：

1. **脏检查提交**：未改动描述/备注时，提交原始 HTML 字符串，不提交 `innerHTML`，避免浏览器的规范化序列化把表格结构改形。
2. **保存前净化**：白名单 `<p> <br> <b> <strong> <i> <em> <u> <s> <h1>-<h6> <ul> <ol> <li> <blockquote> <code> <pre> <table> <tr> <td> <th> <img> <a> <span>`；剥掉 `<script>/<style>/<iframe>/<object>` 与所有 `on*` 属性；`href/src` 再过 `safeUrl()`，`javascript:`、`data:`（图片除外）一律丢弃。
3. **粘贴降级**：`paste` 事件拦下，按纯文本插入（换行转 `<p>`），并提示「已按纯文本粘贴，图片请用插图按钮」。外站富文本原样粘进来会带一堆不可控样式。

插图：工具条「插入图片」→ `<input type="file" accept="image/*">` → `POST /Attachments/image`（multipart）→ 取 `data.url` 插入 `<img src>`。单张 ≤10MB，与 PC 一致。

## 9. 附件

- `api()` 只发 JSON（`Content-Type` 写死、`JSON.stringify`）。上传必须**另写** `uploadFile()`：`FormData` + `fetch`，**不要**手动设 `Content-Type`（边界由浏览器补），超时放宽到 60s（50MB 在 4G 上 15s 不够）。
- 选择文件：`<input type="file" multiple>`，`before-upload` 校验大小 ≤50MB 与危险 MIME 黑名单（沿用 PC 那份清单：exe/bat/sh/msi/php/js/py/asp/jsp/jar/class 等）。
- 上限 10 个，超出提示「最多 10 个，当前已选 N 个」。
- 列表项：文件名 + 体积 + 「预览」（仅图片）/「下载」/「删除」；删除走 `POST /Attachments/delete`，二次确认。
- 新建态（还没有 `objectId`）上传的附件先本地挂 `id`，保存时随 `attachmentIds` 一起提交；编辑态上传完即挂到 `objectId`，列表从 `/Attachments/lists` 重读。

## 10. 备注的三条链路（别做成一件事）

| 链路 | 写入 | 读取 | H5 落点 |
| --- | --- | --- | --- |
| 表单「备注」字段 | `UpdateBug` 的 `remark` | `GetBugById` | 编辑页卡 6 |
| 详情「添加备注」 | `POST /Remark/add`（`entityType:Bug`、`entityId:objectId`、`content` 富文本） | `GET /Remark/lists` | 详情页底部抽屉 |
| 备注历史 | 同上只读 | 同上 | 详情页「流转记录」（已有） |

三者共用同一份历史列表，但写入口不同。H5 不做 PC 表单里那个「备注历史记录」开关——详情页已经有一份，编辑页再放一份只会把长表单撑得更长。

## 11. 评分（P1）

抽屉五项：预计工时、本质工时、实际工时、评分、特殊加分、评分说明。

- 评分 `POST /ProjectBug/ScoreBug?bugId=`：`{ score, specialBonus, scoreRemark, estHours, essHours }`
- 测试评分 `POST /ProjectBug/ScoreTestBug?bugId=`：`{ testScore, testSpecialBonus, testScoreRemark, testEstHours, testEssHours }`
- 成功后把返回值同步到 `form` / `detail` 的对应工时字段，**但保存时仍要剔除那四个预计/本质工时**。
- 权限：PC 用 `project:bug:score` 控制两枚按钮。现有 `ensurePerms()` 只把权限压成一个 `work:status` 布尔（`state.permState`），需要顺带存一份权限数组（`state.perms = list`）才能判断；取不到权限时**隐藏**按钮而不是置灰——PC 也是不渲染。

## 12. 权限与降级

- 前端不做新增/编辑/删除的门禁（与 PC 一致，PC 这三枚按钮也不判权限），越权由后端 403 兜底，`api()` 已抛「无权限访问」。
- 评分/测试评分按 `project:bug:score` 显隐。
- 权限接口失败按现有口径：`unknown` 期间隐藏评分，不弹全局离线横幅。

## 13. 数据一致性

- 保存成功 → `state.mine.lastKey = ''` 并 `loadMine(true)` 重查当前筛选；**筛选条件与视图保持不变**（从列表进来改完一条，回去还在原来的筛选里）。
- 删除成功 → 从 `rows` 移除该条、`total-1`；若删的正是当前详情 → 回列表并重查。
- 详情缓存：`state.mine.detail.data` 在保存/添加备注后作废，下次进详情重新 `GetBugById`。
- **不做本地草稿**。Bug 字段多、含义重（状态/解决方案/关闭日期），草稿一旦串到另一条记录就是数据事故；PC 端也没有。拦截逻辑只在「未保存就返回」时弹一次确认。
- 刷新页面：编辑页状态不持久化（与筛选一致的口径），刷新回列表。

## 14. 落地后的文案同步（容易漏）

- `#mdTip` 现在写死「完成、关闭、转交等操作请在电脑端办理」——Bug 页可写之后这句要按 kind 分支，Bug 改为「删除等操作不可撤销」。
- 首页 `HOME_HINT.rd` 现为「全量只读，改在电脑端」，需改为「Bug 可在手机上改」之类。
- `docs/h5-development.md` 的「研发三页只读」「已知限制-未实现」两处同步更新。

## 15. 风险与待确认

1. **`UpdateBug` 是整体覆盖还是部分更新？** 若是整体覆盖，未传字段会被清空，H5 必须回传全量（PC 就是这么做的）；若是部分更新，剔除空值才安全。这一条决定第 7 节的组装方式，必须先实测。
2. **状态 → 解决方案/日期是否由后端强制？** PC 前端不校验。若后端也放任，H5 也放任；若后端会拒，前端要提前提示。
3. **`testStatus` 谁维护？** 表单无控件，编辑保存可能把它冲掉。实测一次「改标题保存后 `testStatus` 是否还在」。
4. **上传接口的移动端可行性**：`/Attachments/file` 与 `/Attachments/image` 是 multipart，需现场验证 CORS 与 50MB 的实际耗时；必要时把单文件上限在 H5 侧下调并在文案里说明。
5. **「我的Bug」是否同步可写**：PC 同一套组件、可编辑可删除，只是没有新增与批量删除。H5 的 `#/me/bug` 是否跟着开，需要确认——开了会多一份入口与权限风险，不开则两端能力不一致。

## 16. 分期与改动点

**P0（编辑闭环）**：`parseDetail` / `state.mine.form` / `switchTab` 三态 → `renderBugForm` / `collectBugForm` / `validateBugForm` / `submitBug` / `deleteBug` → `uploadFile` → 富文本组件（`rte` 小封装）→ 附件段 → 备注抽屉。CSS 新增约一个表单块（`#mineForm`、`.mform-*`），复用 `.ws-pick`、`.sub-head`、`.modal`、`.toast`。

**P1（补齐）**：评分抽屉 + `state.perms`、列表多选与批量删除。

**P2（可选）**：编辑页内联备注历史、附件进度条、错误字段自动滚动定位。

## 17. 验收清单

1. 新增：只填标题 + 产品即可保存成功；保存后列表出现该条，编号由后端生成
2. 新增态不出现状态/解决人/解决方案/关闭人等字段；编辑态全部出现
3. 编辑：改标题后保存，描述里的表格、图片、颜色原样保留（未触碰描述时不重新序列化）
4. 编辑：只改状态为 `resolved`、不填解决方案，软提示可确认提交
5. 选产品 → 模块与关联任务可选项随之变化；清空产品后两者禁用并清值
6. 选带负责人的模块且指派人空 → 指派人自动填 + toast
7. 附件：>50MB 拒绝、exe 拒绝、第 11 个拒绝；图片可预览、其他可下载、删除有确认
8. 新建态先传附件再保存 → 保存后重新进编辑，附件仍在
9. 详情「添加备注」→ 提交后「流转记录」多一条，时间与作者正确
10. 删除：确认后列表少一条、`total` 减 1；删的若是当前详情则回列表
11. 401 / 403 / 超时 / 断网四种失败：输入不丢、按钮复位、提示对应文案
12. 320px 宽无横向溢出；底部保存条不被安全区遮挡；长表单滚动时底栏固定
13. `node --check` 通过；六个既有场景（登录校验、日志三态、草稿四场景、列表切换、320 窄屏、空态）无回归
