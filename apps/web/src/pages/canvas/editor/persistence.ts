import { isTimelineNode, timelineNodeSize, timelineNodeData } from './video/timeline-node'
import { remapMembers } from './groups/membership'
import { remapPromptParts } from './prompt'
import type {
  CanvasAccess,
  CanvasBatch,
  CanvasBatchResult,
  CanvasSnapshot,
  SavedCanvas,
} from '@/types/canvas'
import type { CanvasDocument } from './document'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { nodePolicies } from './nodes/builtins'
import { remapScript } from './script/document'

export function serializeCanvas(
  state: CanvasDocument & {
    name: string
    viewport: CanvasSnapshot['viewport']
    catalog: ModelTemplate[]
  },
  taskBindings: Record<string, string> = {},
): CanvasSnapshot {
  const byID = new Map(state.nodes.map((n) => [n.id, n]))
  return {
    name: state.name.trim() || '未命名画布',
    viewport: { ...state.viewport },
    nodes: state.nodes.map((n) => {
      const saved = nodePolicies.get(n.type).serialize(n, taskBindings[n.id])
      // The canvas API omits empty slices. Emit its canonical form to avoid
      // a second save when an untouched editor is restored.
      const authoring =
        isTimelineNode(n) && !n.data.authoring?.timeline?.length ? {} : n.data.authoring
      return {
        id: n.id,
        type: n.type,
        schemaVersion: 1,
        name: n.name,
        position: { ...n.position },
        size: nodePolicies.get(n.type).size(n, state.catalog),
        zIndex: n.zIndex ?? 0,
        ...saved,
        ...(authoring ? { data: { ...saved.data, authoring } } : {}),
      }
    }),
    edges: state.edges.map((e) => {
      const source = byID.get(e.source)
      if (!source) throw new Error('连线来源节点不存在')
      const policy = nodePolicies.get(source.type)
      return {
        id: e.id,
        source: e.source,
        target: e.target,
        order: e.order,
        sourcePort: policy.outputPort,
        targetPort: e.derived
          ? 'source-media'
          : byID.get(e.target)?.type === 'director'
            ? 'panorama'
            : policy.referencePort,
      }
    }),
  }
}
export const canvasSnapshot = (doc: SavedCanvas): CanvasSnapshot => ({
  name: doc.canvas.name,
  viewport: doc.viewport,
  nodes: doc.nodes,
  edges: doc.edges,
})
const canonical = (value: unknown) =>
  JSON.stringify(value, (_, item: unknown) =>
    item && typeof item === 'object' && !Array.isArray(item)
      ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b)))
      : item,
  )
const same = (a: unknown, b: unknown) => canonical(a) === canonical(b)
const fields = ['name', 'position', 'size', 'zIndex', 'data'] as const
export function positionOnlyBatch(batch: CanvasBatch) {
  return (
    !batch.name &&
    !batch.viewport &&
    !batch.scriptApply &&
    batch.nodes.update.length > 0 &&
    batch.nodes.create.length +
      batch.nodes.delete.length +
      batch.edges.create.length +
      batch.edges.update.length +
      batch.edges.delete.length ===
      0 &&
    batch.nodes.update.every(({ changes }) =>
      Object.entries(changes).every(([key, value]) => value == null || key === 'position'),
    ) &&
    batch.nodes.update.every(({ changes }) => changes.position != null)
  )
}
export function canvasDiff(
  base: CanvasSnapshot,
  current: CanvasSnapshot,
  access: CanvasAccess,
  revision: number,
  requestId = crypto.randomUUID(),
): CanvasBatch | null {
  const oldNodes = new Map(base.nodes.map((n) => [n.id, n])),
    newNodes = new Map(current.nodes.map((n) => [n.id, n]))
  const oldEdges = new Map(base.edges.map((e) => [e.id, e])),
    newEdges = new Map(current.edges.map((e) => [e.id, e]))
  const nodes: CanvasBatch['nodes'] = { create: [], update: [], delete: [] },
    edges: CanvasBatch['edges'] = { create: [], update: [], delete: [] }
  for (const node of current.nodes) {
    const before = oldNodes.get(node.id)
    if (!before) {
      nodes.create.push({
        ...node,
        result: undefined,
        layerAssets: undefined,
        directorAssets: undefined,
        directorModels: undefined,
        scriptAssets: undefined,
      })
      continue
    }
    const changes: Record<string, unknown> = {}
    for (const key of fields) if (!same(before[key], node[key])) changes[key] = node[key]
    if (
      node.taskId &&
      (before.data.assetId !== node.data.assetId ||
        !same(before.data.outputSelection, node.data.outputSelection))
    )
      changes.expectedTaskId = node.taskId
    if (before.type !== node.type || before.schemaVersion !== node.schemaVersion)
      throw new Error('节点类型不能直接替换')
    if (Object.keys(changes).length) nodes.update.push({ id: node.id, changes })
  }
  for (const id of oldNodes.keys()) if (!newNodes.has(id)) nodes.delete.push(id)
  for (const edge of current.edges) {
    const before = oldEdges.get(edge.id)
    if (!before) edges.create.push(edge)
    else if (!same({ ...before, version: undefined }, { ...edge, version: undefined }))
      edges.update.push({ id: edge.id, changes: edge })
  }
  for (const id of oldEdges.keys()) if (!newEdges.has(id)) edges.delete.push(id)
  const changed =
    nodes.create.length +
    nodes.update.length +
    nodes.delete.length +
    edges.create.length +
    edges.update.length +
    edges.delete.length
  if (!changed && same(base.viewport, current.viewport) && base.name === current.name) return null
  return {
    ...access,
    requestId,
    baseRevision: revision,
    nodes,
    edges,
    ...(base.name !== current.name ? { name: current.name } : {}),
    ...(!same(base.viewport, current.viewport) ? { viewport: current.viewport } : {}),
  }
}
export function acknowledgeCanvas(base: CanvasSnapshot, result: CanvasBatchResult): CanvasSnapshot {
  const nodes = new Map(base.nodes.map((n) => [n.id, n])),
    edges = new Map(base.edges.map((e) => [e.id, e]))
  for (const id of result.nodes.deleted) nodes.delete(id)
  for (const n of [...result.nodes.created, ...result.nodes.updated]) nodes.set(n.id, n)
  for (const id of result.edges.deleted) edges.delete(id)
  for (const e of [...result.edges.created, ...result.edges.updated]) edges.set(e.id, e)
  return {
    name: result.canvas.name,
    viewport: result.viewport,
    nodes: [...nodes.values()],
    edges: [...edges.values()],
  }
}
export function restoreCanvas(snapshot: CanvasSnapshot) {
  return {
    name: snapshot.name,
    viewport: snapshot.viewport,
    nodes: snapshot.nodes.map((n) => ({
      id: n.id,
      type: n.type,
      schemaVersion: 1 as const,
      name: n.name,
      position: n.position,
      size: n.size,
      zIndex: n.zIndex,
      data: {
        ...nodePolicies.get(n.type).restore(n),
        ...(n.data.authoring ? { authoring: n.data.authoring } : {}),
        // An empty editor is a model-free video with explicit empty authoring
        // and the editor's frame. Ordinary empty video nodes have no authoring.
        ...(n.type === 'video' &&
        n.data.authoring &&
        !Object.keys(n.data.authoring).length &&
        !n.data.generation &&
        !n.data.assetId &&
        !n.result &&
        !n.data.prompt &&
        n.size.width === timelineNodeSize.width &&
        n.size.height === timelineNodeSize.height
          ? timelineNodeData()
          : {}),
      },
    })),
    edges: snapshot.edges.map(({ id, source, target, order, targetPort }) => ({
      id,
      source,
      target,
      order,
      ...(targetPort === 'source-media' ? { derived: true } : {}),
    })),
  }
}
export function copyCanvasSnapshot(snapshot: CanvasSnapshot): CanvasSnapshot {
  const ids = new Map(snapshot.nodes.map((n) => [n.id, crypto.randomUUID()]))
  return {
    name: `${snapshot.name.slice(0, 190)} 副本`,
    viewport: snapshot.viewport,
    nodes: snapshot.nodes.map((n) => ({
      ...n,
      id: ids.get(n.id)!,
      data: remapScript(remapPromptParts(remapMembers(n.data, ids), ids), ids),
      taskId: undefined,
    })),
    edges: snapshot.edges.map((e) => ({
      ...e,
      id: crypto.randomUUID(),
      source: ids.get(e.source)!,
      target: ids.get(e.target)!,
    })),
  }
}
