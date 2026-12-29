import type { ImageTask } from '@opengencanvas/client/types/image-generation'
import type { CanvasDocument } from '../document'
import { compositionFromTask } from './layers/document'
import { hasPinnedHistoryResult, selectedImageResult } from './outputs'

const rank = {
  queued: 0,
  submitting: 1,
  processing: 2,
  saving: 3,
  succeeded: 4,
  failed: 4,
  uncertain: 4,
}
export function mergeTasks(current: Record<string, ImageTask>, tasks: ImageTask[]) {
  let merged = current
  for (const task of tasks) {
    const old = merged[task.id]
    const delta = old ? Date.parse(task.updatedAt) - Date.parse(old.updatedAt) : 1
    if (
      old &&
      (delta < 0 ||
        (delta === 0 &&
          (olderMediaAction(old, task) ||
            rank[task.status] < rank[old.status] ||
            (task.status === old.status && task.progress < old.progress))))
    )
      continue
    if (old === task) continue
    if (merged === current) merged = { ...current }
    merged[task.id] = task
  }
  return merged
}

function olderMediaAction(old: ImageTask, incoming: ImageTask) {
  return (
    !!old.mediaAction &&
    (!incoming.mediaAction ||
      Date.parse(incoming.mediaAction.updatedAt) < Date.parse(old.mediaAction.updatedAt))
  )
}

export function reconcileResults(
  document: CanvasDocument,
  bindings: Record<string, string>,
  tasks: Record<string, ImageTask>,
): CanvasDocument {
  let changed = false
  const nodes = document.nodes.map((node) => {
    if (node.type !== 'image' && node.type !== 'video' && node.type !== 'audio') return node
    const task = tasks[bindings[node.id]]
    if (
      task &&
      (node.data.authoring?.mutedTaskId === task.id || hasPinnedHistoryResult(node, task.id))
    )
      return node
    // Server-owned runs bind results through the authoritative canvas save.
    // Merely observing task completion must not create a second browser write.
    if (task?.canvasWriteOwner === 'server') return node
    if (node.type === 'audio') {
      if (task?.kind !== 'audio' || task.status !== 'succeeded') return node
      const selected = node.data.outputSelection
      const result =
        (selected?.taskId === task.id
          ? task.audioOutputs?.find((o) => o.asset.id === selected.assetId)?.asset
          : undefined) ?? task.result
      if (!result || result.id === node.data.result?.id) return node
      changed = true
      return {
        ...node,
        data: {
          ...node.data,
          result,
          ...(selected?.taskId !== task.id ? { outputSelection: undefined } : {}),
        },
      }
    }
    if (task?.kind === 'audio') return node
    const composition =
      node.data.layerComposition ??
      (task?.imageOperation?.kind === 'layers' ? compositionFromTask(task) : undefined)
    const result = task ? selectedImageResult(node, task) : undefined
    if (
      task?.status !== 'succeeded' ||
      (task.kind ?? 'image') !== node.type ||
      !result ||
      (node.data.result?.id === result.id && node.data.layerComposition === composition)
    )
      return node
    changed = true
    return {
      ...node,
      data: {
        ...node.data,
        result,
        ...(composition
          ? {
              layerComposition: composition,
              layerAssets: node.data.layerAssets ?? task.outputs?.map((o) => o.asset),
            }
          : {}),
        ...(node.data.outputSelection?.taskId !== task.id ? { outputSelection: undefined } : {}),
      },
    }
  })
  return changed ? { nodes, edges: document.edges } : document
}
