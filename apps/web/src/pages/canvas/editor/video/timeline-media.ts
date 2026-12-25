import { canAddConnected, canConnect } from '../document'
import { connectNodes } from '../commands'
import type { CanvasNode } from '../document'
import type { CanvasEditor } from '../editor'
import { imageResultPosition, placeEditorCardByNode } from '../image/result-position'
import { isTimelineNode } from './timeline-node'
import type { MediaAsset } from '@/types/media'

// A video's quick action reopens its connected editor. Old inline timelines
// keep their own draft key and continue to use the original workspace.
export function timelineWorkspaceTarget(editor: CanvasEditor, nodeId: string) {
  const graph = editor.read()
  const source = graph.nodes.find((n) => n.id === nodeId)
  if (
    source?.data.result?.contentType !== 'video/mp4' ||
    source.data.authoring?.timeline ||
    !editor.canEditNode(nodeId)
  )
    return nodeId
  const outputs = new Set(
    graph.edges.filter((e) => e.source === nodeId && !e.derived).map((e) => e.target),
  )
  const linked = graph.nodes.find((n) => outputs.has(n.id) && isTimelineNode(n))
  if (linked) return linked.id
  if (!canAddConnected(graph, 'video', nodeId, undefined, false, 'timeline')) return nodeId
  const point = placeEditorCardByNode(editor, nodeId, 'right')
  return point
    ? (editor.commands.add('video', point, nodeId, undefined, 'top-left', false, 'timeline') ??
        nodeId)
    : nodeId
}

// Imported media belongs on the input side. Insert the node and the reference
// as one undoable operation without switching selection away from the editor.
export function insertTimelineInput(editor: CanvasEditor, targetId: string, input: CanvasNode) {
  const state = editor.read()
  const target = state.nodes.find((n) => n.id === targetId)
  if (!target || !isTimelineNode(target) || !editor.canEditNode(targetId)) return false
  const node = {
    ...input,
    position: imageResultPosition(target, input, state.nodes, state.catalog, 'left'),
  }
  const next = connectNodes(
    { nodes: [...state.nodes, node], edges: state.edges },
    node.id,
    targetId,
  )
  if (next.edges === state.edges) return false
  editor.commands.insertGraph(
    { nodes: [node], edges: next.edges.slice(state.edges.length) },
    targetId,
  )
  return true
}

export function connectTimelineInput(
  editor: CanvasEditor,
  targetId: string,
  source: { id: string; label: string; asset?: MediaAsset },
) {
  const state = editor.read()
  const target = state.nodes.find((n) => n.id === targetId)
  if (!isTimelineNode(target) || !editor.canEditNode(targetId)) return false
  const existing = state.nodes.find((n) => n.data.result?.id === source.id)
  if (existing) {
    if (state.edges.some((e) => e.target === targetId && e.source === existing.id && !e.derived))
      return true
    if (!canConnect(state, existing.id, targetId)) return false
    editor.commands.connect(existing.id, targetId)
    return true
  }
  const asset = source.asset
  if (!asset || asset.id !== source.id || asset.contentType === 'image/svg+xml') return false
  return insertTimelineInput(editor, targetId, {
    id: crypto.randomUUID(),
    schemaVersion: 1,
    name: source.label.slice(0, 200),
    type: asset.contentType.startsWith('image/')
      ? 'image'
      : asset.contentType === 'video/mp4'
        ? 'video'
        : 'audio',
    position: { x: 0, y: 0 },
    data: { text: '', prompt: '', result: asset },
  })
}
