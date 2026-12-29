import { isTimelineNode, timelineNodeData } from './video/timeline-node'
import { isContainer, memberIds } from './groups/membership'
import type { SavedNode } from '@/types/canvas'
import { nodePolicies } from './nodes/builtins'
import type { MediaAsset } from '@/types/media'
import type { GenerationSettings } from '@opengencanvas/client/lib/models/parameters'

// Editor document is adapted to the row-based save contract; React Flow runtime fields stay separate.
export type NodeKind = SavedNode['type']
export type CanvasNode = {
  id: string
  type: NodeKind
  schemaVersion: 1
  name: string
  position: { x: number; y: number }
  size?: { width: number; height: number }
  zIndex?: number
  data: {
    authoring?: SavedNode['data']['authoring']
    cinemaLook?: SavedNode['data']['cinemaLook']
    script?: SavedNode['data']['script']
    scriptView?: SavedNode['data']['scriptView']
    scriptAssets?: SavedNode['scriptAssets']
    director?: SavedNode['data']['director']
    directorAssets?: SavedNode['directorAssets']
    directorModels?: SavedNode['directorModels']
    audio?: SavedNode['data']['audio']
    text: string
    richText?: SavedNode['data']['richText']
    textColor?: SavedNode['data']['textColor']
    prompt: string
    promptParts?: SavedNode['data']['promptParts']
    generation?: GenerationSettings
    result?: MediaAsset
    group?: SavedNode['data']['group']
    storyboard?: SavedNode['data']['storyboard']
    repaint?: SavedNode['data']['repaint']
    imageRecipe?: SavedNode['data']['imageRecipe']
    imageBatch?: SavedNode['data']['imageBatch']
    imageEditor?: SavedNode['data']['imageEditor']
    imageAnalysis?: SavedNode['data']['imageAnalysis']
    imageStyle?: SavedNode['data']['imageStyle']
    imageOperation?: SavedNode['data']['imageOperation']
    layerComposition?: SavedNode['data']['layerComposition']
    layerAssets?: SavedNode['layerAssets']
    outputSelection?: SavedNode['data']['outputSelection']
  }
}
export type CanvasEdge = {
  id: string
  source: string
  target: string
  order: number
  derived?: boolean
}
export type CanvasDocument = { nodes: CanvasNode[]; edges: CanvasEdge[] }

// A group is an interaction endpoint only. Saved edges always belong to its members.
export function connectionSources(document: CanvasDocument, source: string): CanvasNode[] {
  const node = document.nodes.find((node) => node.id === source)
  if (!node) return []
  if (!isContainer(node)) return [node]
  const byId = new Map(document.nodes.map((node) => [node.id, node]))
  return memberIds(node).flatMap((id) => {
    const member = byId.get(id)
    return member &&
      ['text', 'image', 'video'].includes(member.type) &&
      !member.data.layerComposition
      ? [member]
      : []
  })
}

export function canConnect(document: CanvasDocument, source: string, target: string): boolean {
  const group = document.nodes.find((node) => node.id === source && isContainer(node))
  if (group) {
    if (memberIds(group).includes(target)) return false
    const sources = connectionSources(document, source)
    const edges = [...document.edges]
    let added = false
    for (const member of sources) {
      if (edges.some((edge) => edge.source === member.id && edge.target === target)) continue
      if (!canConnect({ nodes: document.nodes, edges }, member.id, target)) return false
      edges.push({ id: '', source: member.id, target, order: 0 })
      added = true
    }
    return added
  }
  if (document.edges.length >= 4000) return false
  if (
    document.nodes.some((node) => node.id === source && node.type === 'audio') &&
    !['script', 'video'].includes(document.nodes.find((node) => node.id === target)?.type ?? '')
  )
    return false
  if (document.nodes.some((n) => n.id === source && !!n.data.layerComposition)) return false
  const sourceNode = document.nodes.find((n) => n.id === source)
  const targetDirector = document.nodes.find((n) => n.id === target)
  if (
    isTimelineNode(targetDirector) &&
    (!sourceNode ||
      !['image', 'video', 'audio'].includes(sourceNode.type) ||
      isTimelineNode(sourceNode))
  )
    return false
  if (isTimelineNode(sourceNode) && targetDirector?.type !== 'video') return false
  if (sourceNode?.data.authoring?.videoEffectId && targetDirector?.type !== 'video') return false
  if (sourceNode?.type === 'script') return false
  if (
    targetDirector?.type === 'script' &&
    sourceNode?.type !== 'text' &&
    sourceNode?.type !== 'image' &&
    sourceNode?.type !== 'video' &&
    sourceNode?.type !== 'audio'
  )
    return false
  if (
    sourceNode?.type === 'director' &&
    targetDirector?.type !== 'image' &&
    targetDirector?.type !== 'video'
  )
    return false
  if (
    targetDirector?.type === 'director' &&
    (sourceNode?.type !== 'image' || document.edges.some((e) => e.target === target && !e.derived))
  )
    return false
  if (source === target || !document.nodes.some((n) => n.id === source)) return false
  const targetNode = document.nodes.find((n) => n.id === target)
  if (targetNode?.type === 'audio' && document.nodes.find((n) => n.id === source)?.type !== 'text')
    return false
  if (
    !targetNode ||
    (!nodePolicies.get(targetNode.type).acceptsInput &&
      !(targetNode.type === 'text' && targetNode.data.authoring?.instruction !== undefined))
  )
    return false
  if (document.edges.some((e) => e.source === source && e.target === target)) return false
  const pending = [target]
  const visited = new Set<string>()
  while (pending.length) {
    const current = pending.pop()!
    if (current === source) return false
    if (visited.has(current)) continue
    visited.add(current)
    pending.push(...document.edges.filter((e) => e.source === current).map((e) => e.target))
  }
  return true
}

export function canAddConnected(
  doc: CanvasDocument,
  type: NodeKind,
  source?: string,
  target?: string,
  ai = false,
  variant?: 'timeline',
) {
  if (doc.nodes.length >= 1000) return false
  if (!source && !target) return true
  const id = ':candidate'
  const candidate: CanvasNode = {
    id,
    type,
    name: '',
    schemaVersion: 1,
    position: { x: 0, y: 0 },
    data:
      variant === 'timeline'
        ? timelineNodeData()
        : {
            ...nodePolicies.get(type).createData(),
            ...(ai && type === 'text' ? { authoring: { instruction: '' } } : {}),
          },
  }
  const next = { nodes: [...doc.nodes, candidate], edges: doc.edges }
  return (!source || canConnect(next, source, id)) && (!target || canConnect(next, id, target))
}
