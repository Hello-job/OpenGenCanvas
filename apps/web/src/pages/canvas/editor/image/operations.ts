import type { components } from '@opengencanvas/contracts'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { isRecord } from '@/pages/canvas/editor/nodes/draft-data'

export type ImageOperation = components['schemas']['CanvasImageOperation']
export type ExpandFrame = components['schemas']['CanvasExpandFrame']
export const operationModels = (models: ModelTemplate[], kind: ImageOperation['kind']) =>
  models.filter(
    (model) => model.kind === 'image' && model.canGenerate && model.imageOperations?.includes(kind),
  )

export function readImageOperation(value: unknown): ImageOperation | undefined {
  if (
    !isRecord(value) ||
    !['expand', 'cutout', 'layers', 'layer-redraw'].includes(String(value.kind)) ||
    typeof value.sourceAssetId !== 'string' ||
    !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value.sourceAssetId)
  )
    return
  if (value.kind === 'layers') {
    const selections = value.selections ?? []
    if (
      !Array.isArray(selections) ||
      selections.length > 16 ||
      !selections.every(
        (b) =>
          Array.isArray(b) &&
          b.length === 4 &&
          b.every(Number.isInteger) &&
          b[0] >= 0 &&
          b[1] >= 0 &&
          b[2] <= 1000 &&
          b[3] <= 1000 &&
          b[0] < b[2] &&
          b[1] < b[3],
      ) ||
      value.frame !== undefined
    )
      return
    return {
      kind: 'layers',
      sourceAssetId: value.sourceAssetId,
      ...(selections.length ? { selections } : {}),
    }
  }
  if (value.selections !== undefined) return
  if (value.kind === 'cutout' || value.kind === 'layer-redraw')
    return value.frame === undefined
      ? { kind: value.kind, sourceAssetId: value.sourceAssetId }
      : undefined
  const f = value.frame
  if (
    !isRecord(f) ||
    ![f.width, f.height, f.x, f.y].every((n) => typeof n === 'number' && Number.isInteger(n))
  )
    return
  const frame = f as ExpandFrame
  if (
    frame.width < 32 ||
    frame.height < 32 ||
    frame.width > 4096 ||
    frame.height > 4096 ||
    frame.width * frame.height > 4194304 ||
    frame.x < 0 ||
    frame.y < 0 ||
    frame.x >= frame.width ||
    frame.y >= frame.height
  )
    return
  return { kind: 'expand', sourceAssetId: value.sourceAssetId, frame: { ...frame } }
}
