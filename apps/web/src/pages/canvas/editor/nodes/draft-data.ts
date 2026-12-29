import { isCinemaLook } from '@/pages/canvas/editor/cinema-look'
import type { CanvasNode } from '../document'
import {
  getModel,
  type ModelTemplate,
  type ParameterValue,
} from '@opengencanvas/client/lib/models/parameters'
import type { SavedNode } from '@/types/canvas'
import type { PromptPart } from '../prompt'

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

export function serializeDraft(node: CanvasNode): Pick<SavedNode, 'data'> {
  return {
    data: {
      ...(node.data.cinemaLook && { cinemaLook: structuredClone(node.data.cinemaLook) }),
      text: node.data.text,
      prompt: node.data.prompt,
      ...(node.data.promptParts?.length
        ? { promptParts: structuredClone(node.data.promptParts) }
        : {}),
      ...(node.data.generation ? { generation: structuredClone(node.data.generation) } : {}),
    },
  }
}
export function restoreDraft(node: SavedNode): CanvasNode['data'] {
  return {
    text: node.data.text,
    prompt: node.data.prompt,
    cinemaLook: node.data.cinemaLook,
    promptParts: node.data.promptParts,
    generation: node.data.generation,
  }
}

// Shared parsing of published model fields, not shared image/video output or execution rules.
export function readDraft(
  data: unknown,
  kind: ModelTemplate['kind'] | undefined,
  catalog: ModelTemplate[],
): CanvasNode['data'] | null {
  if (!isRecord(data) || typeof data.text !== 'string' || typeof data.prompt !== 'string')
    return null
  const result: CanvasNode['data'] = { text: data.text, prompt: data.prompt }
  if (data.cinemaLook !== undefined) {
    if ((kind !== 'image' && kind !== 'video') || !isCinemaLook(data.cinemaLook, kind)) return null
    result.cinemaLook = structuredClone(data.cinemaLook)
  }
  if (data.promptParts !== undefined) {
    if (!Array.isArray(data.promptParts) || data.promptParts.length > 10000) return null
    const parts: PromptPart[] = []
    for (const part of data.promptParts) {
      if (!isRecord(part)) return null
      if (part.type === 'text' && typeof part.text === 'string')
        parts.push({ type: 'text', text: part.text })
      else if (
        part.type === 'reference' &&
        typeof part.nodeId === 'string' &&
        /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(part.nodeId)
      )
        parts.push({ type: 'reference', nodeId: part.nodeId })
      else return null
    }
    result.promptParts = parts
  }
  const generation = data.generation
  if (generation === undefined) return result
  if (
    !isRecord(generation) ||
    typeof generation.modelId !== 'string' ||
    typeof generation.templateRevision !== 'string' ||
    !isRecord(generation.parameters)
  )
    return null
  const model = getModel(generation.modelId, catalog)
  if (!kind || !model || model.kind !== kind) return null
  const parameters: Record<string, ParameterValue> = {}
  for (const field of model.fields) {
    const value = generation.parameters[field.key]
    // Retain unsupported primitive values as visible conflicts, never nested/executable payloads.
    if (
      !(
        typeof value === 'string' ||
        typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value))
      )
    )
      return null
    parameters[field.key] = value
  }
  result.generation = {
    modelId: model.id,
    templateRevision: generation.templateRevision.slice(0, 100),
    parameters,
    drafts: {},
  }
  return result
}
