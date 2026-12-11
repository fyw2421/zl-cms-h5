import { api } from '../lib/http'
import { mfParams } from '../features/lists'
import type { ListFeature, ListFilter, ListItem } from '../features/lists'

export interface PageResult {
  list: ListItem[]
  total: number
}

export interface PageArgs {
  page: number
  pageSize: number
  tab?: string
  /** 部门任务接口按账号绑定部门取数 */
  deptId?: string
  filter?: ListFilter
}

/* 列表接口：三条都返回 { code, count, data }，分页参数 page / pageSize。
   data 可能是数组，也可能是 { list | items | rows } 包一层，两种都认 */
export async function fetchListPage(feature: ListFeature, args: PageArgs): Promise<PageResult> {
  const params: Record<string, string | number> = { page: args.page, pageSize: args.pageSize }
  if (feature.tabs && args.tab) params.queryType = args.tab
  if (feature.dept && args.deptId) params.deptId = args.deptId
  if (args.filter) Object.assign(params, mfParams(feature.kind, args.filter))

  const r = await api<unknown>('get', feature.api, { params })
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '读取失败')

  const d = r.data as ListItem[] | { list?: ListItem[]; items?: ListItem[]; rows?: ListItem[] } | undefined
  const list = Array.isArray(d) ? d : ((d && (d.list || d.items || d.rows)) || [])
  const total = typeof r.count === 'number' ? r.count : list.length
  return { list, total }
}

export interface Option {
  id: string
  label: string
}

/* 模块候选：项目 → 模块树 → 按层级扁平化（子级用全角空格缩进）。
   多项目时一级节点前缀项目名，否则 43 个「首页」分不清属于谁 */
export async function fetchModules(): Promise<Option[]> {
  const pj = await api<Array<{ id: number | string; projectName?: string; name?: string }>>('get', '/Project/GetProjects', {
    params: { page: 1, pageSize: 100 }
  })
  const projects = pj && pj.code === 0 && Array.isArray(pj.data) ? pj.data : []
  const flat: Option[] = []

  for (const p of projects) {
    const r = await api<Array<ModuleNode>>('get', '/ProjectModule/GetModuleTree', { params: { projectId: p.id } })
    if (!r || r.code !== 0 || !Array.isArray(r.data)) continue
    const pName = p.projectName || p.name || ''
    const walk = (nodes: ModuleNode[], depth: number): void => {
      for (const n of nodes || []) {
        flat.push({
          id: String(n.id),
          label:
            '　'.repeat(depth) +
            (depth === 0 && projects.length > 1 ? pName + ' · ' : '') +
            (n.name || '模块 ' + n.id)
        })
        walk(n.children || [], depth + 1)
      }
    }
    walk(r.data, 0)
  }
  return flat
}

interface ModuleNode {
  id: number | string
  name?: string
  children?: ModuleNode[]
}

/* 指派人候选：全量 43 人，与 PC 端同源（不是项目成员） */
export async function fetchPeople(): Promise<Option[]> {
  const r = await api<Array<{ id: number | string; realName?: string; userName?: string }>>('get', '/User/GetUsers', {
    params: { page: 1, pageSize: 1000 }
  })
  if (!r || r.code !== 0 || !Array.isArray(r.data)) return []
  return r.data.map((u) => ({
    id: String(u.id),
    label: u.realName || u.userName || '用户 ' + u.id
  }))
}

/* 焦点候选：/Focus/GetFocusTree 是两层树，扁平化后一级不带缩进、二级缩进 */
export async function fetchFocusTree(): Promise<Option[]> {
  const r = await api<Array<FocusNode>>('get', '/Focus/GetFocusTree')
  const flat: Option[] = []
  const walk = (nodes: FocusNode[], depth: number): void => {
    for (const n of nodes || []) {
      flat.push({ id: String(n.id), label: '　'.repeat(depth) + (n.name || '焦点 ' + n.id) })
      walk(n.children || [], depth + 1)
    }
  }
  walk(r && r.code === 0 && Array.isArray(r.data) ? r.data : [], 0)
  return flat
}

interface FocusNode {
  id: number | string
  name?: string
  children?: FocusNode[]
}
