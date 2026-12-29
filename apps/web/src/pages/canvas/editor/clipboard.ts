import type { CanvasDocument, CanvasNode } from './document'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { safeVectorSource } from './image/svg-source'
import { isRecord } from './nodes/draft-data'
import { nodePolicies } from './nodes/builtins'
import { videoGenerationCount } from './video/generation-count'

export function parseClipboardNode(text: string, catalog: ModelTemplate[] = []): CanvasNode | null {
  if (text.length > 200_000) return null
  try {
    const value = JSON.parse(text)
    const n = value?.format === 'opengencanvas-node-v1' ? value.node : null
    if (!n || typeof n.type !== 'string' || !nodePolicies.has(n.type) || typeof n.name !== 'string')
      return null
    const data = nodePolicies.get(n.type).clipboard(n.data, catalog)
    if (!data) return null
    const a: unknown = n.data.authoring
    if (isRecord(a)) {
      const settings: NonNullable<CanvasNode['data']['authoring']> = {}
      if (n.type === 'text' && !data.imageStyle) {
        if (typeof a.instruction === 'string' && a.instruction.length <= 12000) {
          settings.instruction = a.instruction
          if (typeof a.textModelId === 'string' && /^[a-zA-Z0-9._:/-]{1,160}$/.test(a.textModelId))
            settings.textModelId = a.textModelId
        } else if (
          typeof a.videoEffectId === 'string' &&
          /^[a-z0-9_-]{1,80}$/.test(a.videoEffectId)
        ) {
          settings.videoEffectId = a.videoEffectId
        }
      } else if (n.type === 'video') {
        if (
          !data.generation &&
          !data.result &&
          Array.isArray(a.timeline) &&
          a.timeline.length <= 30
        ) {
          const timeline: NonNullable<typeof settings.timeline> = []
          let length = 0
          const validId = (v: unknown): v is string =>
            typeof v === 'string' && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v)
          for (const item of a.timeline) {
            if (
              !isRecord(item) ||
              !validId(item.assetId) ||
              (item.audioId !== undefined && !validId(item.audioId)) ||
              typeof item.mute !== 'boolean' ||
              typeof item.start !== 'number' ||
              typeof item.end !== 'number' ||
              !Number.isFinite(item.start) ||
              !Number.isFinite(item.end) ||
              item.start < 0 ||
              item.end > 86400 ||
              item.end - item.start < 0.039999
            )
              return null
            length += item.end - item.start
            if (length > 600.00001) return null
            timeline.push({
              assetId: item.assetId,
              start: item.start,
              end: item.end,
              mute: item.mute,
              ...(item.audioId ? { audioId: item.audioId } : {}),
            })
          }
          settings.timeline = timeline
        }
        const { videoMode, videoCount } = a
        if (
          videoMode === 'auto' ||
          videoMode === 'frames' ||
          videoMode === 'reference' ||
          videoMode === 'edit' ||
          videoMode === 'draft' ||
          videoMode === 'final'
        )
          settings.videoMode = videoMode
        if (
          typeof videoCount === 'number' &&
          Number.isInteger(videoCount) &&
          videoCount >= 1 &&
          videoCount <= 8
        )
          settings.videoCount = videoGenerationCount(videoCount)
      } else if (n.type === 'image' && typeof a.svg === 'string' && a.svg.length <= 105000) {
        settings.svg = safeVectorSource(a.svg)
      }
      if (Object.keys(settings).length) data.authoring = settings
    }
    return {
      id: '',
      schemaVersion: 1,
      type: n.type,
      name: n.name.slice(0, 200),
      position: { x: 0, y: 0 },
      data,
    }
  } catch {
    return null
  }
}

// Clipboard is untrusted. Reuse each registered node's sanitizer, never import task state or URLs.
export function parseClipboardGraph(
  text: string,
  catalog: ModelTemplate[] = [],
): CanvasDocument | null {
  const legacy = parseClipboardNode(text, catalog)
  if (legacy) return { nodes: [{ ...legacy, id: 'legacy' }], edges: [] }
  if (text.length > 2_000_000) return null
  try {
    const value = JSON.parse(text)
    if (
      value?.format !== 'opengencanvas-graph-v1' ||
      !Array.isArray(value.nodes) ||
      !Array.isArray(value.edges) ||
      !value.nodes.length ||
      value.nodes.length > 1000 ||
      value.edges.length > 4000
    )
      return null
    const nodes: CanvasNode[] = []
    const ids = new Set<string>()
    for (const raw of value.nodes) {
      const node = parseClipboardNode(
        JSON.stringify({ format: 'opengencanvas-node-v1', node: raw }),
        catalog,
      )
      if (
        !node ||
        typeof raw.id !== 'string' ||
        ids.has(raw.id) ||
        !Number.isFinite(raw.position?.x) ||
        !Number.isFinite(raw.position?.y) ||
        Math.abs(raw.position.x) > 1_000_000 ||
        Math.abs(raw.position.y) > 1_000_000
      )
        return null
      ids.add(raw.id)
      nodes.push({
        ...node,
        id: raw.id,
        position: { x: raw.position.x, y: raw.position.y },
        ...(Number.isFinite(raw.size?.width) &&
        raw.size.width >= 1 &&
        raw.size.width <= (raw.type === 'group' ? 32768 : 4096) &&
        Number.isFinite(raw.size?.height) &&
        raw.size.height >= 1 &&
        raw.size.height <= (raw.type === 'group' ? 32768 : 4096)
          ? { size: { width: raw.size.width, height: raw.size.height } }
          : {}),
      })
    }
    const edges = value.edges
      .filter(
        (edge: { source?: string; target?: string; order?: number } | null) =>
          edge &&
          typeof edge.source === 'string' &&
          ids.has(edge.source) &&
          typeof edge.target === 'string' &&
          ids.has(edge.target) &&
          Number.isInteger(edge.order) &&
          edge.order! >= 0,
      )
      .map(
        (
          edge: { source: string; target: string; order: number; derived?: boolean },
          index: number,
        ) => ({
          id: `clipboard-${index}`,
          ...(edge.derived === true ? { derived: true } : {}),
          source: edge.source,
          target: edge.target,
          order: edge.order,
        }),
      )
    return { nodes, edges }
  } catch {
    return null
  }
}
