/* 日志的时间口径：逐条照搬旧单文件（todayStr / nowHHmm / toMinutes / isFiveStep /
   snapFive / timeOnly / calcHours / hasOverlap），别在这里「顺手优化」——
   「5 分钟倍数」「当天结束不晚于当前时间」「时段不交叉」三条都直接决定服务端收不收。 */

export interface TimeSlot {
  startTime: string
  endTime: string
}

const p2 = (n: number): string => String(n).padStart(2, '0')

/** 本地时区的今天（YYYY-MM-DD）；不要用 toISOString，那是 UTC，晚上 8 点后会差一天 */
export function todayStr(): string {
  const d = new Date()
  return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate())
}

/** 本地时区的当前 HH:mm，用于「当天日志结束时间不能晚于现在」的判定 */
export function nowHHmm(): string {
  const d = new Date()
  return p2(d.getHours()) + ':' + p2(d.getMinutes())
}

export function toMinutes(hhmm?: string | null): number | null {
  if (!hhmm) return null
  const parts = String(hhmm).split(':')
  const h = Number(parts[0])
  const m = Number(parts[1])
  if (isNaN(h) || isNaN(m)) return null
  return h * 60 + m
}

/* 解析不出来时返回 true（交给后续 a>=b / 格式校验去报错），否则空值会被误判成「不是 5 分钟倍数」 */
export function isFiveStep(hhmm: string): boolean {
  const m = toMinutes(hhmm)
  if (m === null) return true
  return m >= 0 && m < 1440 && m % 5 === 0
}

export function snapFive(hhmm: string): string {
  const m = toMinutes(hhmm)
  if (m === null) return hhmm
  let snapped = Math.round(m / 5) * 5
  // 夹到当天的合法刻度：23:58 / 23:59 就近取整会得到 24:00，那不是一个时刻
  if (snapped < 0) snapped = 0
  if (snapped > 1435) snapped = 1435
  return p2(Math.floor(snapped / 60)) + ':' + p2(snapped % 60)
}

/** 只取 HH:mm 部分，接口里可能是 "2026-11-11 09:00" */
export function timeOnly(v?: string | null): string {
  if (!v) return ''
  const s = String(v)
  const m = s.match(/(\d{1,2}:\d{2})/)
  return m ? m[1].padStart(5, '0') : s
}

/** 工时合计（小时，保留 1 位）；只累加「起早于止」的有效段 */
export function calcHours(slots: TimeSlot[]): number {
  let total = 0
  ;(slots || []).forEach((s) => {
    const a = toMinutes(timeOnly(s.startTime))
    const b = toMinutes(timeOnly(s.endTime))
    if (a !== null && b !== null && b > a) total += b - a
  })
  return Math.round((total / 60) * 10) / 10
}

export function hasOverlap(slots: TimeSlot[], target: TimeSlot, skipIndex: number): boolean {
  if (!target.startTime || !target.endTime) return false
  const a1 = toMinutes(target.startTime)
  const b1 = toMinutes(target.endTime)
  if (a1 === null || b1 === null) return false
  for (let i = 0; i < slots.length; i++) {
    if (i === skipIndex) continue
    const s = slots[i]
    if (!s.startTime || !s.endTime) continue
    const a2 = toMinutes(s.startTime)
    const b2 = toMinutes(s.endTime)
    if (a2 === null || b2 === null) continue
    if (a1 < b2 && b1 > a2) return true
  }
  return false
}

/** 草稿存盘时间：MM-DD HH:MM（跨天残留的草稿也能看出是哪天存的） */
export function fmtDraftAt(ts?: number): string {
  const d = new Date(ts || Date.now())
  return p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes())
}
