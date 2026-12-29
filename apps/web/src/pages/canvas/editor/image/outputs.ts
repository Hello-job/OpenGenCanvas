import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { ImageTask } from '@opengencanvas/client/types/image-generation'

export const selectableOutputs = (task: ImageTask) =>
  (task.kind === 'audio' ? [] : (task.outputs ?? [])).filter(
    (output) =>
      (task.kind !== 'audio' && task.imageOperation?.kind !== 'cutout') ||
      output.role === 'foreground',
  )

export function hasPinnedHistoryResult(node: CanvasNode, taskId: string) {
  return node.data.outputSelection?.baseTaskId === taskId && !!node.data.result
}

export function selectedImageResult(node: CanvasNode, task: ImageTask) {
  if (node.data.authoring?.mutedTaskId === task.id) return undefined
  if (hasPinnedHistoryResult(node, task.id)) return node.data.result
  const selected = node.data.outputSelection
  if (selected?.taskId === task.id) {
    const output = selectableOutputs(task).find((item) => item.asset.id === selected.assetId)
    if (output) return output.asset
  }
  return task.result
}
