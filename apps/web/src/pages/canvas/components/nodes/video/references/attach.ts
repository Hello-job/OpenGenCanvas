import { getModel } from '@opengencanvas/client/lib/models/parameters'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { connectNodes } from '@/pages/canvas/editor/commands'
import { imageResultPosition } from '@/pages/canvas/editor/image/result-position'
import { referenceIssue } from '@/pages/canvas/editor/prompt'
import { videoInputs } from '@/pages/canvas/editor/video/reference-mode'
import { videoReferences as t } from '@/i18n/messages/video-references'
import type { MediaKind } from '@/types/media'

export function referenceCapacity(editor: CanvasEditor, id: string, kind: MediaKind) {
  const state = editor.read()
  const target = state.nodes.find((n) => n.id === id)
  if (target?.type !== 'video' || !editor.canEditNode(id)) throw new Error(t.unavailable)
  const model = getModel(target.data.generation?.modelId, state.catalog)
  const mode = target.data.authoring?.videoMode
  if (
    !model?.canGenerate ||
    model.kind !== 'video' ||
    mode === 'final' ||
    (mode === 'frames' && kind !== 'image')
  )
    throw new Error(t.blocked)
  const max = {
    image: model.maxImages ?? 0,
    video: model.maxVideos ?? 0,
    audio: model.supportsAudioReference ? 1 : 0,
  }[kind]
  if (!max) throw new Error(t.blocked)
  const limit = Math.min(max, mode === 'frames' ? 2 : mode === 'edit' && kind === 'video' ? 1 : max)
  const used = videoInputs(state, id).filter((n) => n.type === kind)
  if (new Set(used.map((n) => n.data.result?.id ?? n.id)).size >= limit) throw new Error(t.limit)
  return { target, model, mode, state }
}

// Re-check the live model and graph after the asynchronous upload. Commit the
// new source and its edge in one undo step, keeping the output node selected.
export function attachReference(editor: CanvasEditor, id: string, input: CanvasNode) {
  const asset = input.data.result
  if (!asset || (input.type !== 'image' && input.type !== 'video' && input.type !== 'audio'))
    throw new Error(t.unavailable)
  const { target, model, mode, state } = referenceCapacity(editor, id, input.type)
  const duration = 'durationMs' in asset ? (asset.durationMs ?? 0) : 0
  if (
    input.type === 'audio' &&
    (asset.byteSize > (model.supportsSeedanceDraft ? 15 : 16) * 1024 * 1024 ||
      (model.supportsSeedanceDraft && (duration < 2000 || duration > 30000)))
  )
    throw new Error(t.invalidAudio)
  if (
    input.type === 'video' &&
    model.supportsSeedanceDraft &&
    (duration < (mode === 'edit' ? 4000 : 2000) || duration > 30000)
  )
    throw new Error(t.invalidVideo)
  const node = {
    ...input,
    position: imageResultPosition(target, input, state.nodes, state.catalog, 'left'),
  }
  const graph = { nodes: [...state.nodes, node], edges: state.edges }
  if (node.type !== 'audio') {
    const issue = referenceIssue(graph, id, node, model)
    if (issue) throw new Error(issue)
  }
  const next = connectNodes(graph, node.id, id)
  if (next.edges === state.edges) throw new Error(t.unavailable)
  editor.commands.insertGraph({ nodes: [node], edges: next.edges.slice(state.edges.length) }, id)
}
