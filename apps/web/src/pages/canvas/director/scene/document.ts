import schemas from '@/constants/director-schema.json'
import type {
  DirectorDeskProject,
  DirectorStoredDocument,
  DirectorStoredProject,
} from '@/types/director'
import type { CanvasNode, CanvasEdge } from '@/pages/canvas/editor/document'

type Schema = {
  type?: string
  enum?: unknown[]
  $ref?: string
  minimum?: number
  maximum?: number
  exclusiveMinimum?: number
  minItems?: number
  maxItems?: number
  items?: Schema | boolean
  prefixItems?: Schema[]
  required?: string[]
  properties?: Record<string, Schema>
  additionalProperties?: boolean | Schema
}
function matches(value: unknown, schema: Schema, depth = 0): boolean {
  if (depth > 24) return false
  if (schema.$ref)
    return matches(
      value,
      (schemas as Record<string, Schema>)[schema.$ref.split('/').at(-1)!],
      depth + 1,
    )
  if (schema.enum) return schema.enum.includes(value)
  switch (schema.type) {
    case 'string':
      return typeof value === 'string' && value.length <= 16384 && !value.includes('\0')
    case 'number':
      return (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        (schema.minimum === undefined || value >= schema.minimum) &&
        (schema.maximum === undefined || value <= schema.maximum) &&
        (schema.exclusiveMinimum === undefined || value > schema.exclusiveMinimum)
      )
    case 'boolean':
      return typeof value === 'boolean'
    case 'array':
      return (
        Array.isArray(value) &&
        value.length <= Math.min(schema.maxItems ?? 128, 128) &&
        value.length >= (schema.minItems ?? 0) &&
        value.every((v, index) => {
          const item = schema.prefixItems?.[index] ?? schema.items
          return typeof item === 'boolean' ? item : !!item && matches(v, item, depth + 1)
        })
      )
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return false
      const record = value as Record<string, unknown>
      if (Object.keys(record).length > 128 || schema.required?.some((k) => record[k] === undefined))
        return false
      return Object.entries(record).every(([k, v]) =>
        schema.properties?.[k]
          ? matches(v, schema.properties[k], depth + 1)
          : typeof schema.additionalProperties === 'object'
            ? matches(v, schema.additionalProperties, depth + 1)
            : schema.additionalProperties !== false,
      )
    }
    default:
      return false
  }
}
export function readDirectorDocument(value: unknown): DirectorStoredDocument | null {
  if (
    !matches(value, schemas.DirectorDeskNodeDocument as Schema) ||
    new TextEncoder().encode(JSON.stringify(value)).length > 120 * 1024
  )
    return null
  const document = value as DirectorStoredDocument
  if (document.project.objects.some((o) => o.framing && o.kind !== 'camera')) return null
  return structuredClone(document)
}
export function storedDirectorProject(project: DirectorDeskProject): DirectorStoredProject {
  const { panoramaUrl: _url, ...scene } = project.scene
  const stored = {
    ...project,
    scene,
    cameraShots: project.cameraShots?.map(({ url: _shot, previewUrl: _preview, ...shot }) => shot),
  }
  // Session actions clear optional fields with undefined; JSON storage omits those keys.
  return JSON.parse(JSON.stringify(stored)) as DirectorStoredProject
}
export function runtimeDirectorProject(doc: DirectorStoredDocument): DirectorDeskProject {
  return {
    ...structuredClone(doc.project),
    scene: {
      ...doc.project.scene,
      ...(doc.project.scene.panoramaAssetId
        ? { panoramaUrl: `/api/v1/image-assets/${doc.project.scene.panoramaAssetId}` }
        : {}),
    },
    cameraShots: doc.project.cameraShots?.map((shot) => ({
      ...shot,
      url: `/api/v1/image-assets/${shot.assetId}`,
    })),
  }
}
export function resolveDirectorPanoramaConnection(
  id: string,
  nodes: CanvasNode[],
  edges: CanvasEdge[],
) {
  const edge = edges.find((e) => e.target === id && !e.derived)
  const source = nodes.find((n) => n.id === edge?.source)
  return edge && source?.type === 'image' && source.data.result
    ? {
        edgeId: edge.id,
        assetId: source.data.result.id,
        url: source.data.result.url,
        previewUrl: source.data.result.url,
        label: source.name,
      }
    : null
}
