import { api } from '../lib/http'

/* 日期类型（工作日 / 节假日·加班日）只来自 PC 的日期配置模块：
   GET /DateConfig/GetMonthDateConfigs/{year}/{month} → [{ date, workdayType, remark }]
   接口只回「被人工改过的日子」，没回的日子按 PC 的默认规则算（周一到周五工作日、周末节假日，
   见 PC 端 CalendarConfig 里的 defaultDayType）。部门日志能不能提交按这个类型分叉：
   工作日要求全员当天都有日志，节假日/加班日只要求有一人提交。 */

export type DayType = 'normal' | 'holiday'

/** 一个月的配置只拉一次：key 是 'YYYY-MM'，存的是同一个 Promise，并发点击共用一次请求 */
const monthCache = new Map<string, Promise<Map<string, DayType>>>()

function monthCacheKey(year: number, month: number): string {
  return String(year) + '-' + String(month).padStart(2, '0')
}

async function fetchMonth(year: number, month: number): Promise<Map<string, DayType>> {
  const r = await api<Array<{ date?: string; workdayType?: string }>>(
    'get',
    '/DateConfig/GetMonthDateConfigs/' + year + '/' + month
  )
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '读取工作日配置失败')
  const map = new Map<string, DayType>()
  const list = Array.isArray(r.data) ? r.data : []
  list.forEach((d) => {
    const day = d && d.date ? String(d.date).slice(0, 10) : ''
    if (!day) return
    map.set(day, d.workdayType === 'holiday' ? 'holiday' : 'normal')
  })
  return map
}

function loadMonth(year: number, month: number): Promise<Map<string, DayType>> {
  const key = monthCacheKey(year, month)
  const hit = monthCache.get(key)
  if (hit) return hit
  const task = fetchMonth(year, month)
  monthCache.set(key, task)
  // 失败不进缓存，下次点击还能重试一次
  task.catch(() => {
    if (monthCache.get(key) === task) monthCache.delete(key)
  })
  return task
}

/**
 * 某天是工作日还是节假日（含加班日）。
 * 返回 null 表示「判不出来」——配置读不到（没权限 / 网络 / 500）时不下结论，
 * 调用方不要拿 null 当工作日去拦人，否则法定假日会被误拦。
 */
export async function resolveDayType(date: string): Promise<DayType | null> {
  const year = Number(date.slice(0, 4))
  const month = Number(date.slice(5, 7))
  if (!year || !month) return null
  try {
    const hit = (await loadMonth(year, month)).get(date)
    if (hit) return hit
  } catch {
    return null
  }
  // 与 PC 默认规则一致：周一(1)到周五(5)工作日，周六周日节假日
  const wd = new Date(date + 'T00:00:00').getDay()
  return wd >= 1 && wd <= 5 ? 'normal' : 'holiday'
}