import type { CanvasNode } from '../document'

export { editorCardSize as timelineNodeSize } from '../editor-card'

export function timelineNodeData(): CanvasNode['data'] {
  return { text: '', prompt: '', authoring: { timeline: [] } }
}

// A regular video generator may also have a cut list. It still owns a model or a result.
export function isTimelineNode(node?: CanvasNode) {
  return (
    node?.type === 'video' &&
    !node.data.generation &&
    !node.data.result &&
    node.data.authoring?.timeline !== undefined
  )
}

export function timelineDraftKey(user: string | undefined, canvas: string, node: string) {
  return JSON.stringify(['canvas', user, canvas, node])
}
