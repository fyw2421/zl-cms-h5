/**
 * 新旧视觉对照：把旧单文件（zl-cms-h5.html）和 Vue 构建（dist）用同一视口、
 * 同一登录态、同一套假接口各截一张，逐像素比对，输出每页差异百分比。
 *
 * 用法：
 *   npm run build
 *   npm run preview -- --port 4173 --strictPort --host 127.0.0.1   # 另开一个终端
 *   npm run parity:visual
 *
 * 旧文件由本脚本自己在 4174 起一个临时静态服，不改仓库里的任何文件。
 * 截图落在 .parity-out/（已在 .gitignore），不污染 docs/。
 * 判定线：单页差异 ≤ 0.05% 视为一致；超过会打印文件名，人工看一眼再决定改哪边。
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import { PNG } from 'pngjs'

const LEGACY_PORT = 4174
const OUT = '.parity-out'
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT)

const legacyHtml = fs.readFileSync('zl-cms-h5.html', 'utf8')
const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(legacyHtml)
})
await new Promise((r) => server.listen(LEGACY_PORT, '127.0.0.1', r))

const jwt = () => {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url')
  return `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: '7', exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`
}

/* 报表图：两边同一份 PNG，避免因为图片本身不同而误判 */
function makePng() {
  const w = 1200, h = 440
  const png = new PNG({ width: w, height: h })
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) << 2
      const line = y % 40 === 0
      png.data[i] = line ? 221 : 255
      png.data[i + 1] = line ? 221 : 255
      png.data[i + 2] = line ? 221 : 255
      png.data[i + 3] = 255
    }
  }
  return PNG.sync.write(png).toString('base64')
}
const REPORT_B64 = makePng()

const today = new Date()
const pad = (n) => String(n).padStart(2, '0')
const todayStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`

const rows = [
  {
    id: 2012, code: 'BUG-2026-012', title: '导出报表在 iOS Safari 下空白',
    projectName: '中流 OA', moduleName: '报表', businessName: '移动端',
    severity: 'critical', priority: 'urgent', status: 'active', statusKey: 'active',
    proposerName: '张三', creatorName: '张三', assigneeName: '王强', resolverName: '王强',
    createTime: '2026-12-09 10:12:00', description: '<p>点导出后页面空白，控制台报错。</p>'
  },
  {
    id: 2013, code: 'BUG-2026-013', title: '列表筛选条件切换后不刷新',
    projectName: '中流 OA', moduleName: '列表', businessName: '移动端',
    severity: 'high', priority: 'high', status: 'resolved', statusKey: 'resolved',
    proposerName: '李四', creatorName: '李四', assigneeName: '张三',
    createTime: '2026-12-08 16:40:00', description: '<p>切换 kind 后仍显示旧数据。</p>'
  }
]

const detail = {
  id: 2012, objectId: 'bug-2012', code: 'BUG-2026-012',
  title: '导出报表在 iOS Safari 下空白',
  description: '<p>点导出后页面空白，控制台报错。</p><p>只在中流 OA 的月度报表出现。</p>',
  solution: '', projectName: '中流 OA', moduleName: '报表',
  severity: 'critical', priority: 'urgent', status: 'active', statusKey: 'active',
  proposerName: '张三', creatorName: '张三', assigneeName: '王强', resolverName: '王强',
  testerName: '李四', createTime: '2026-12-09 10:12:00',
  startResolveDate: '2026-12-09', resolvedDate: '', resolveActualHours: 2.5
}

const logs = [
  {
    userId: 7, deptId: 88, realName: '张三', workStatus: 'normal',
    workContent: '<p>1. 完成日志页迁移；<br>2. 补齐部门日志截图预览，长文本用于验证折行。</p>',
    workHours: 7,
    workTimeSlots: [
      { startTime: `${todayStr} 09:00`, endTime: `${todayStr} 12:00` },
      { startTime: `${todayStr} 13:30`, endTime: `${todayStr} 17:30` }
    ],
    isDeptSubmit: 0
  },
  {
    userId: 8, deptId: 88, realName: '李四', workStatus: 'normal',
    workContent: '<p>整理接口文档</p>', workHours: 8,
    workTimeSlots: [{ startTime: `${todayStr} 09:00`, endTime: `${todayStr} 18:00` }],
    isDeptSubmit: 0
  }
]

const stats = [
  { employeeName: '张三', deptName: '研发部', totalWorkHours: 23.5, normalWorkdays: 3, workDays: 3, leaveDays: 0, overtimeDays: 0, averageWorkHours: 7.83, attendanceAverageWorkHours: 7.2 },
  { employeeName: '李四', deptName: '研发部', totalWorkHours: 41.2, normalWorkdays: 5, workDays: 5, leaveDays: 0, overtimeDays: 1, averageWorkHours: 8.24, attendanceAverageWorkHours: 8.0 }
]

const depts = [{ id: 88, deptName: '研发部' }]

function mockApi(pathname) {
  const p = pathname.replace('/api', '')
  const json = (data, extra = {}) => ({ code: 0, data, ...extra })
  if (p === '/Worklog/GetAccessibleDepartments') return json(depts)
  if (p === '/Worklog/GetWorklogs') return json(logs)
  if (p === '/Worklog/ConfirmDeptWorklogSubmit') return json(true)
  if (p === '/ProjectBug/GetBugs' || p === '/ProjectBug/GetMyBugs') return json(rows, { count: rows.length })
  if (p === '/ProjectBug/GetBugById') return json(detail)
  if (p === '/Attachments/lists') return json([{ id: 'a1', fileName: '报错截图.png', fileSize: 20480, filePath: 'x' }])
  if (p === '/Project/GetProjects') return json([{ id: 1, projectName: '中流 OA' }])
  if (p === '/ProjectModule/GetModuleTree') return json([{ id: 1, name: '报表', children: [] }])
  if (p === '/User/GetUsers') return json([{ id: 7, realName: '张三' }, { id: 8, realName: '李四' }])
  if (p === '/Focus/GetFocusTree') return json([])
  if (p === '/dept/GetDepts' || p === '/WorkStatistics/GetAccessibleDepartments') return json(depts)
  if (p === '/Value/GetCurrentPermissions') return json({ permissions: ['work:status'] })
  if (p === '/WorkReport/GetWorkStatusConfirms') return json({ status: 1 })
  if (p === '/WorkReport/GetDepartmentMonthlySummaryImage' || p === '/WorkReport/GetCombinedDepartmentReportImage')
    return json({ imageData: REPORT_B64, imageFormat: 'png', width: 1200, height: 440, fileSize: 128000, generatedAt: '2026-12-11 09:00' })
  if (p === '/WorkStatistics/GetWorkStatistics') return json(stats)
  return json([])
}

/* 页面清单：hash 两边一致 */
const pages = [
  ['home', '#/'],
  ['list-bug', '#/rd/bug'],
  ['detail-bug', '#/rd/bug/2012'],
  ['log-mine', '#/work/mine'],
  ['log-dept', '#/work/dept'],
  ['stat', '#/work/stat'],
  ['report', '#/work/msum'],
  ['bug-new', '#/rd/bug/new']
]

/* 交互态：同一串点击后再比一次，验证「点完之后」也一致 */
const states = [
  ['report-detail', '#/work/msum', (p) => p.locator('.ws-seg button', { hasText: '明细' }).click()],
  ['home-to-log', '#/', async (p) => { await p.locator('.mine-cell', { hasText: '日志' }).first().click(); await p.waitForTimeout(700) }],
  ['log-tab-dept', '#/work/mine', (p) => p.locator('.log-tabs button', { hasText: '部门日志' }).click()]
]

const browser = await chromium.launch({ channel: 'msedge' })

async function shoot(base, hash, file, action) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.addInitScript(([token]) => {
    localStorage.setItem(
      'lw_h5_auth_v1',
      JSON.stringify({ token, expiresAt: Date.now() + 3600e3, userId: '7', deptId: '88', deptName: '研发部', realName: '张三', role: 'user' })
    )
    localStorage.setItem('lw_h5_last_seen_v1', String(Date.now()))
  }, [jwt()])
  await page.route('**/api/**', (route) => {
    const u = new URL(route.request().url())
    route.fulfill({ json: mockApi(u.pathname) })
  })
  await page.goto(base + hash)
  await page.waitForTimeout(1300)
  if (action) await action(page).catch(() => {})
  await page.waitForTimeout(600)
  await page.screenshot({ path: file })
  const box = await page.evaluate(() => ({
    bodyH: document.body.scrollHeight,
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
    topbar: (() => { const t = document.querySelector('.topbar'); return t ? Math.round(t.getBoundingClientRect().height) : null })()
  }))
  const url = page.url()
  await ctx.close()
  return { box, errors, url }
}

function diff(a, b) {
  const A = PNG.sync.read(fs.readFileSync(a))
  const B = PNG.sync.read(fs.readFileSync(b))
  if (A.width !== B.width || A.height !== B.height) return { pct: -1, note: `尺寸不同 ${A.width}x${A.height} vs ${B.width}x${B.height}` }
  let n = 0
  for (let i = 0; i < A.data.length; i += 4) {
    const d = Math.max(Math.abs(A.data[i] - B.data[i]), Math.abs(A.data[i + 1] - B.data[i + 1]), Math.abs(A.data[i + 2] - B.data[i + 2]))
    if (d > 8) n++
  }
  return { pct: (100 * n) / (A.width * A.height), note: '' }
}

let bad = 0
console.log('页面')
for (const [name, hash] of pages) {
  const o = await shoot(`http://127.0.0.1:${LEGACY_PORT}/`, hash, path.join(OUT, `${name}-old.png`))
  const n = await shoot('http://127.0.0.1:4173/zl-cms-h5/', hash, path.join(OUT, `${name}-new.png`))
  const d = diff(path.join(OUT, `${name}-old.png`), path.join(OUT, `${name}-new.png`))
  const sameBox =
    o.box.bodyH === n.box.bodyH && o.box.scrollW === n.box.scrollW && o.box.clientW === n.box.clientW && o.box.topbar === n.box.topbar
  if (d.pct > 0.05 || !sameBox) bad++
  console.log(`  ${name.padEnd(10)} 差异 ${d.pct < 0 ? 'n/a' : d.pct.toFixed(3) + '%'} 盒子${sameBox ? '一致' : '不一致'} ${d.note}`)
  if (!sameBox) console.log('    旧', JSON.stringify(o.box), '\n    新', JSON.stringify(n.box))
  if (o.errors.length || n.errors.length) console.log('    报错', o.errors, n.errors)
}

console.log('交互态')
for (const [name, hash, act] of states) {
  const o = await shoot(`http://127.0.0.1:${LEGACY_PORT}/`, hash, path.join(OUT, `s-${name}-old.png`), act)
  const n = await shoot('http://127.0.0.1:4173/zl-cms-h5/', hash, path.join(OUT, `s-${name}-new.png`), act)
  const d = diff(path.join(OUT, `s-${name}-old.png`), path.join(OUT, `s-${name}-new.png`))
  const sameHash = o.url.split('#')[1] === n.url.split('#')[1]
  if (d.pct > 0.05 || !sameHash) bad++
  console.log(`  ${name.padEnd(14)} 差异 ${d.pct < 0 ? 'n/a' : d.pct.toFixed(3) + '%'} 路由${sameHash ? '一致' : '不一致'}`)
}

await browser.close()
server.close()
console.log(bad === 0 ? '\n全部一致（≤0.05%）' : `\n${bad} 处需要核对，图在 ${OUT}/`)
process.exitCode = bad === 0 ? 0 : 1
