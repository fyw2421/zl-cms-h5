import { api } from '../lib/http'
import { escapeHtml, safeUrl } from '../lib/html'
import type { AttachItem } from '../lib/upload'
import type { BugModel } from '../features/bug'

export type OptPair = [string, string]

export async function fetchBugById(id: string | number): Promise<BugModel> {
  const r = await api<BugModel>('get', '/ProjectBug/GetBugById', { params: { id } })
  if (!r || r.code !== 0) throw new Error((r && r.msg) || 'Bug读取失败')
  if (!r.data) throw new Error('Bug 不存在或已删除')
  return r.data
}

/* 选项：产品 / 焦点 是全局的；模块与任务跟着「所属产品」走，换产品要重拉 */
export async function fetchProjects(): Promise<OptPair[]> {
  const r = await api<Array<{ id: number | string; projectName?: string; name?: string }>>('get', '/Project/GetProjects', {
    params: { page: 1, pageSize: 100 }
  })
  return (r && r.code === 0 && Array.isArray(r.data) ? r.data : []).map((p) => [
    String(p.id),
    p.projectName || p.name || '产品 ' + p.id
  ])
}

interface TreeNode {
  id: number | string
  name?: string
  children?: TreeNode[]
}

export async function fetchFocusOptions(): Promise<OptPair[]> {
  const r = await api<TreeNode[]>('get', '/Focus/GetFocusTree')
  const flat: OptPair[] = []
  const walk = (nodes: TreeNode[], depth: number): void => {
    for (const n of nodes || []) {
      flat.push([String(n.id), '　'.repeat(depth) + (n.name || '焦点 ' + n.id)])
      walk(n.children || [], depth + 1)
    }
  }
  walk(r && r.code === 0 && Array.isArray(r.data) ? r.data : [], 0)
  return flat
}

export async function fetchModuleOptions(projectId: string | number): Promise<OptPair[]> {
  const r = await api<TreeNode[]>('get', '/ProjectModule/GetModuleTree', { params: { projectId } })
  const flat: OptPair[] = []
  const walk = (nodes: TreeNode[], depth: number): void => {
    for (const n of nodes || []) {
      flat.push([String(n.id), '　'.repeat(depth) + (n.name || '模块 ' + n.id)])
      walk(n.children || [], depth + 1)
    }
  }
  walk(r && r.code === 0 && Array.isArray(r.data) ? r.data : [], 0)
  return flat
}

export async function fetchTaskOptions(projectId: string | number): Promise<OptPair[]> {
  const r = await api<unknown>('get', '/ProjectTask/GetTasks', { params: { projectId, page: 1, pageSize: 200 } })
  const d = r && r.code === 0 ? r.data : null
  const list = Array.isArray(d) ? d : ((d && ((d as Record<string, unknown>).list || (d as Record<string, unknown>).rows || (d as Record<string, unknown>).items)) as Array<Record<string, unknown>>) || []
  return (list as Array<Record<string, unknown>>).map((t) => [
    String(t.id),
    (t.code ? String(t.code) + ' - ' : '') + String(t.title || t.name || '任务 ' + t.id)
  ])
}

export async function saveBugForm(model: BugModel, body: Record<string, unknown>): Promise<number> {
  const url = model.id ? '/ProjectBug/UpdateBug' : '/ProjectBug/CreateBug'
  const r = await api<{ id?: number; Id?: number }>('post', url, { body })
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '保存失败')
  return model.id || (r.data && (r.data.id || r.data.Id)) || 0
}

/* 删除：PC 走 POST + query 参数 */
export async function deleteBug(id: string | number): Promise<void> {
  const r = await api('post', '/ProjectBug/DeleteBug', { params: { id } })
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '删除失败')
}

/* 表单附件：列表按 Bug 的 objectId 取（不是记录 id），删除走 /Attachments/delete */
export async function fetchBugAttachments(objectId: string): Promise<AttachItem[]> {
  if (!objectId) return []
  const r = await api<Record<string, unknown>[]>('get', '/Attachments/lists', {
    params: { entityType: 'Bug', entityId: objectId }
  })
  if (!r || r.code !== 0 || !Array.isArray(r.data)) return []
  return r.data.map((x) => ({
    id: x.id as number | string | undefined,
    name: String(x.fileName || x.name || x.originalName || '附件'),
    size: Number(x.fileSize || x.size || 0),
    mime: String(x.contentType || x.mimeType || ''),
    url: safeUrl(x.url || x.fileUrl || x.path || x.downloadUrl || '')
  }))
}

export async function deleteAttachment(id: number | string): Promise<void> {
  const r = await api('post', '/Attachments/delete', { params: { id } })
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '删除失败')
}

/* 添加备注：正文按纯文本落库，统一包成 <p>（与 PC 一致） */
export async function addRemark(objectId: string, text: string): Promise<void> {
  const content = text
    .split(/\n+/)
    .map((l) => '<p>' + escapeHtml(l) + '</p>')
    .join('')
  const r = await api('post', '/Remark/add', { body: { entityType: 'Bug', entityId: objectId, content } })
  if (!r || r.code !== 0) throw new Error((r && r.msg) || '备注提交失败')
}
