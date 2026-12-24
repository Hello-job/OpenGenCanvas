import type { CanvasDocument } from '../document'
import type { CanvasEditor } from '../editor'
import { isActiveTask, imageInput } from '../image/generation'
import { memberIds } from './membership'

export function executionOrder(doc: CanvasDocument, groupId: string, unfinished: boolean) {
  return executionLayers(doc, groupId, unfinished).flat()
}

export function executionLayers(doc: CanvasDocument, groupId: string, unfinished: boolean) {
  const group = doc.nodes.find((n) => n.id === groupId)
  if (!group) throw new Error('分组已删除')
  const members = memberIds(group)
  const targets = members.filter((id) => {
    const n = doc.nodes.find((item) => item.id === id)
    return (
      n &&
      ['image', 'video', 'audio'].includes(n.type) &&
      n.data.generation &&
      !n.data.layerComposition &&
      (!unfinished || !n.data.result) &&
      (n.data.prompt.trim() ||
        n.data.imageOperation ||
        doc.edges.some((e) => e.target === id && !e.derived))
    )
  })
  const remaining = new Set(targets),
    order: string[][] = []
  while (remaining.size) {
    const ready = targets.filter(
      (id) =>
        remaining.has(id) &&
        !doc.edges.some((e) => !e.derived && e.target === id && remaining.has(e.source)),
    )
    if (!ready.length) throw new Error('分组内存在循环引用')
    ready.forEach((id) => remaining.delete(id))
    order.push(ready)
  }
  return order
}

export async function submitAndWait(
  editor: CanvasEditor,
  id: string,
  submit: (id: string) => Promise<void>,
  cancelled: () => boolean,
) {
  const runtime = editor.images.read()
  const last = runtime.nodeTasks[id]
  if (
    !editor.read().writable ||
    runtime.submissions[id]?.pending ||
    runtime.submissions[id]?.retryable ||
    isActiveTask(runtime.tasks[last]) ||
    runtime.tasks[last]?.status === 'uncertain' ||
    (last && !runtime.tasks[last])
  )
    throw new Error('请先确认节点任务状态和编辑权限')
  const state = editor.read()
  imageInput(state, state.catalog, id)
  await submit(id)
  const current = editor.images.read(),
    taskId = current.nodeTasks[id]
  if (!taskId || taskId === last)
    throw new Error(current.submissions[id]?.error || '未收到新的任务编号，已停止后续任务')
  const deadline = Date.now() + 60 * 60 * 1000
  while (!cancelled()) {
    if (Date.now() > deadline)
      throw new Error('等待结果超时，已停止后续提交，请在节点历史中查看进度')
    const latest = editor.images.read(),
      task = latest.tasks[taskId]
    if (
      !editor.read().writable ||
      latest.nodeTasks[id] !== taskId ||
      state.hydration !== editor.read().hydration
    )
      throw new Error('节点或画布状态已变更')
    if (task && !isActiveTask(task)) {
      if (task.status !== 'succeeded') throw new Error('生成未成功，后续任务已停止')
      const target = editor.read().nodes.find((n) => n.id === id)
      if (!target || target.data.authoring?.mutedTaskId === task.id)
        throw new Error('当前结果已被清除')
      const result = target.data.result?.id
      if (
        result &&
        (task.result?.id === result ||
          (target.data.outputSelection?.taskId === task.id &&
            target.data.outputSelection.assetId === result))
      )
        return
    }
    await new Promise((resolve) => setTimeout(resolve, 750))
  }
}
