import { timeOnly } from '../lib/time'
import type { LogRow } from './log'

/* 部门日志截图：把当日部门日志画成一张 1130 宽的 PNG。
   规格逐条对齐线上 PC 端 .screenshot-*（真机 getComputedStyle 实测）：
   表 1000 宽水平居中、1px 全网格 #ddd（含行间横线与右框）、表头 #f5f5f5/17px 加粗居中、
   正文 16px、内容行高 26（16×1.6）、时段行高 29（16×1.8）、列宽 60/100/80/630/130。 */

export const SHOT_W = 1130
/** 异常数据兜底阈值（不是 canvas 硬上限 32767），超界截断 */
export const SHOT_MAX_H = 8000
export const SHOT_TABLE_X = 65 // 1000 表在 1130 画布内居中：(1130-1000)/2
export const SHOT_COLS = [60, 100, 80, 630, 130]
export const SHOT_TABLE_W = 1000
const SHOT_BORDER = '#ddd'
const SHOT_HEAD_BG = '#f5f5f5'
const SHOT_HEAD_FS = 17
const SHOT_TITLE_FS = 20
const SHOT_LINE_H = 26
const SHOT_PERIOD_H = 29
const SHOT_PERIOD_GAP = 3
const SHOT_CELL_PAD = 5
const SHOT_FONT = '16px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'

export function shotColX(i: number): number {
  let x = SHOT_TABLE_X
  for (let k = 0; k < i; k++) x += SHOT_COLS[k]
  return x
}

/** Canvas 的 fillText 不展开 \t，而 PC 端 HTML 按 8 字符制表位展开，这里按同一规则补空格 */
export function shotExpandTabs(seg: string): string {
  let out = ''
  let col = 0
  Array.from(seg).forEach((ch) => {
    if (ch === '\t') {
      const n = 8 - (col % 8)
      out += '          '.slice(0, n)
      col += n
    } else {
      out += ch
      col++
    }
  })
  return out
}

/* 按列宽硬折行：字符累积 + measureText，不靠空格分词；保留原文 \n 分段。
   用 Array.from 按码点迭代，避免把 emoji 等代理对劈成半个码元 */
function shotWrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = []
  String(text == null ? '' : text)
    .split('\n')
    .forEach((seg) => {
      let line = ''
      Array.from(shotExpandTabs(seg)).forEach((ch) => {
        if (line && ctx.measureText(line + ch).width > maxW) {
          out.push(line)
          line = ch
        } else {
          line += ch
        }
      })
      if (line) out.push(line)
    })
  return out.length ? out : ['']
}

function shotPeriodLine(slot: { startTime?: string; endTime?: string } | undefined): string {
  const a = timeOnly(slot && slot.startTime)
  const b = timeOnly(slot && slot.endTime)
  if (a && b) return a + ' - ' + b
  return a || b || ''
}

export interface ShotResult {
  truncated: boolean
  /** 实际画布高度 */
  height: number
  /** 实际绘制行数（截断时小于 rows.length） */
  rowsDrawn: number
}

/** 测量 → 定高 → 取 ctx → 绘制；全程只写一次 width/height，禁止行数截断 */
export function drawLogShot(canvas: HTMLCanvasElement, rows: LogRow[], deptName: string, date: string): ShotResult {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前浏览器不支持导出图片（canvas 2d 不可用）')

  // 1) 测量：先算每行行高与总高（此时画布尚未定尺寸）
  const titleBottom = 66 // 标题区(基线36) + margin-bottom 20 后的表头顶线
  const headerH = 40
  const bottomPad = 20
  const rowHeights: number[] = []
  const rowLines: string[][] = []
  const rowPeriods: string[][] = []
  let totalH = titleBottom + headerH
  let truncated = false
  ctx.font = SHOT_FONT
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]
    const contentLines = shotWrap(ctx, r.workContent || '', SHOT_COLS[3] - 16)
    const periods = (Array.isArray(r.workTimeSlots) ? r.workTimeSlots : []).map(shotPeriodLine).filter(Boolean)
    const ch = contentLines.length * SHOT_LINE_H
    const ph = periods.length * SHOT_PERIOD_H + Math.max(0, periods.length - 1) * SHOT_PERIOD_GAP
    const rh = Math.max(ch, ph, SHOT_LINE_H) + SHOT_CELL_PAD * 2
    // 放不下的行不会绘制，测量也到此为止：与绘制用同一判据，让 rowHeights 长度成为「可绘制行数」的唯一事实源
    if (totalH + rh > SHOT_MAX_H - bottomPad) {
      truncated = true
      break
    }
    rowHeights.push(rh)
    rowLines.push(contentLines)
    rowPeriods.push(periods)
    totalH += rh
  }
  totalH += bottomPad

  // 2) 一次性定高，此后不再改 width/height
  canvas.width = SHOT_W
  canvas.height = totalH

  // 3) 绘制（定高后重设字体与对齐）
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, SHOT_W, totalH)

  const yHeader = titleBottom
  const rowY = yHeader + headerH
  let ry = rowY
  const rowTops: number[] = []
  for (let i = 0; i < rowHeights.length; i++) {
    rowTops.push(ry)
    ry += rowHeights[i]
  }
  const tableBottom = ry

  // 标题（.screenshot-title: 20px/700/center/#000）
  ctx.font = 'bold ' + SHOT_TITLE_FS + 'px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#000'
  ctx.fillText('[' + deptName + '][' + date + ']工作日志', SHOT_W / 2, 36)

  // 表头铺底
  ctx.fillStyle = SHOT_HEAD_BG
  ctx.fillRect(SHOT_TABLE_X, yHeader, SHOT_TABLE_W, headerH)

  // 全网格（PC th/td 均 border:1px solid #ddd，含表体行间横线与右框）
  ctx.strokeStyle = SHOT_BORDER
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(SHOT_TABLE_X, yHeader)
  ctx.lineTo(SHOT_TABLE_X + SHOT_TABLE_W, yHeader)
  ctx.moveTo(SHOT_TABLE_X, rowY)
  ctx.lineTo(SHOT_TABLE_X + SHOT_TABLE_W, rowY)
  for (let i = 0; i < rowTops.length; i++) {
    const by = rowTops[i] + rowHeights[i]
    if (by > SHOT_MAX_H - bottomPad) break
    ctx.moveTo(SHOT_TABLE_X, by)
    ctx.lineTo(SHOT_TABLE_X + SHOT_TABLE_W, by)
  }
  ctx.stroke()
  for (let v = 0; v <= 5; v++) {
    // 左框 + 4 列分隔 + 右框竖线
    const vx = v === 5 ? SHOT_TABLE_X + SHOT_TABLE_W : shotColX(v)
    ctx.beginPath()
    ctx.moveTo(vx, yHeader)
    ctx.lineTo(vx, tableBottom)
    ctx.stroke()
  }

  // 表头文字
  ctx.font = 'bold ' + SHOT_HEAD_FS + 'px -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif'
  ctx.fillStyle = '#000'
  const heads = ['序号', '姓名', '工作时长', '工作内容', '工作时间段']
  for (let c = 0; c < 5; c++) {
    ctx.fillText(heads[c], shotColX(c) + SHOT_COLS[c] / 2, yHeader + headerH / 2)
  }

  // 数据行：单元格垂直居中（vertical-align:middle），内容与时段左对齐、其余居中
  ctx.font = SHOT_FONT
  ctx.fillStyle = '#000'
  for (let i = 0; i < rowHeights.length; i++) {
    const top = rowTops[i]
    const rh = rowHeights[i]
    const r = rows[i]
    const contentLines = rowLines[i]
    const periods = rowPeriods[i]
    const ch = contentLines.length * SHOT_LINE_H
    const ph = periods.length * SHOT_PERIOD_H + Math.max(0, periods.length - 1) * SHOT_PERIOD_GAP
    const contentTop = top + (rh - ch) / 2
    const centerY = top + rh / 2

    ctx.textAlign = 'center'
    ctx.fillText(String(i + 1), shotColX(0) + SHOT_COLS[0] / 2, centerY)
    const name = r.realName || (r.userId ? '用户' + r.userId : '用户')
    ctx.fillText(name, shotColX(1) + SHOT_COLS[1] / 2, centerY)
    const h = r.workHours
    const hText = h === null || h === undefined || h === '' ? '' : String(h)
    if (hText) ctx.fillText(hText, shotColX(2) + SHOT_COLS[2] / 2, centerY)
    ctx.textAlign = 'left'
    for (let l = 0; l < contentLines.length; l++) {
      ctx.fillText(contentLines[l], shotColX(3) + 8, contentTop + l * SHOT_LINE_H + SHOT_LINE_H / 2)
    }
    const timeTop = top + (rh - ph) / 2
    for (let p = 0; p < periods.length; p++) {
      ctx.fillText(periods[p], shotColX(4) + 8, timeTop + p * (SHOT_PERIOD_H + SHOT_PERIOD_GAP) + SHOT_PERIOD_H / 2)
    }
  }
  if (truncated) {
    ctx.textAlign = 'center'
    ctx.fillStyle = '#6b7480'
    ctx.fillText('…', SHOT_W / 2, Math.min(tableBottom + 16, SHOT_MAX_H - bottomPad))
  }
  return { truncated, height: totalH, rowsDrawn: rowHeights.length }
}

/** 导出文件名：日期_部门.png，非法文件名字符替换为 _ */
export function shotFileName(date: string, deptName: string): string {
  return '工作日志截图_' + date + '_' + deptName.replace(/[\\/:*?"<>|]/g, '_') + '.png'
}
