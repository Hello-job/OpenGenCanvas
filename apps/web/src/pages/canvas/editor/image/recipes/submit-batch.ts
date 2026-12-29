import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import { imageInput } from '@/pages/canvas/editor/image/generation'
import { createCanvasImageBatch } from '@/services/api/image-generation'
import type { ImageTaskInput } from '@opengencanvas/client/types/image-generation'

export function createImageBatchSubmission(
  editor: CanvasEditor,
  save: Pick<CanvasSaveController, 'beforeOperation' | 'flush'>,
) {
  let frozen: { id: string; items: ImageTaskInput[]; accepted: boolean } | undefined
  return async (nodeId: string, requestId?: string) => {
    if (frozen?.accepted) {
      await save.flush()
      frozen = undefined
      return
    }
    await save.beforeOperation()
    const batch = editor.commands.prepareImageBatch(nodeId, requestId)
    const scope = await save.beforeOperation()
    const state = editor.read()
    if (frozen?.id !== batch.requestId) {
      const items = batch.nodeIds.map((id) => ({
        ...imageInput(state, state.catalog, id),
        requestId: batch.requestId,
        ...scope,
      }))
      frozen = { id: batch.requestId, items, accepted: false }
    }
    const response = await createCanvasImageBatch(frozen.id, frozen.items)
    if (editor.read().hydration !== state.hydration || !editor.read().writable)
      throw new Error('画布编辑资格已改变')
    for (const task of response.tasks)
      if (task.nodeId && editor.read().nodes.some((n) => n.id === task.nodeId))
        editor.images.acceptTask(task.nodeId, task, scope.collaboration?.nodes[task.nodeId])
    if (
      editor.read().nodes.find((n) => n.id === nodeId)?.data.imageBatch?.requestId ===
      batch.requestId
    )
      editor.commands.setImageBatch(nodeId, { count: batch.count })
    frozen.accepted = true
    await save.flush()
    frozen = undefined
  }
}
