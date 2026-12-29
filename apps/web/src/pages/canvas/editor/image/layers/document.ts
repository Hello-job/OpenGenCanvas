import type { components } from '@opengencanvas/contracts'
import type { ImageTask } from '@opengencanvas/client/types/image-generation'
import { isRecord } from '@/pages/canvas/editor/nodes/draft-data'

export type LayerComposition = components['schemas']['CanvasLayerComposition']
export type ImageLayer = components['schemas']['CanvasImageLayer']
const uuid = /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i
export const layerURL = (id: string) => `/api/v1/image-assets/${id}`

export function readLayerComposition(value: unknown): LayerComposition | undefined {
  if (
    !isRecord(value) ||
    value.version !== 1 ||
    typeof value.taskId !== 'string' ||
    !uuid.test(value.taskId) ||
    !Number.isInteger(value.width) ||
    !Number.isInteger(value.height) ||
    Number(value.width) < 1 ||
    Number(value.height) < 1 ||
    Number(value.width) > 4096 ||
    Number(value.height) > 4096 ||
    Number(value.width) * Number(value.height) > 4194304 ||
    !Array.isArray(value.layers) ||
    !value.layers.length ||
    value.layers.length > 17
  )
    return
  if (
    Object.keys(value).some((k) => !['version', 'taskId', 'width', 'height', 'layers'].includes(k))
  )
    return
  const seen = new Set<string>()
  for (const l of value.layers) {
    if (
      !isRecord(l) ||
      typeof l.id !== 'string' ||
      !uuid.test(l.id) ||
      seen.has(l.id) ||
      typeof l.assetId !== 'string' ||
      !uuid.test(l.assetId) ||
      typeof l.name !== 'string' ||
      !l.name.trim() ||
      [...l.name].length > 200 ||
      l.name.includes('\0') ||
      !['flipX', 'flipY', 'visible'].every((k) => typeof l[k] === 'boolean') ||
      (l.redrawNodeId !== undefined &&
        (typeof l.redrawNodeId !== 'string' || !uuid.test(l.redrawNodeId)))
    )
      return
    for (const [key, min, max] of [
      ['x', -2, 2],
      ['y', -2, 2],
      ['width', 0.001, 4],
      ['height', 0.001, 4],
      ['rotation', -360, 360],
      ['opacity', 0, 1],
    ] as const) {
      const n = l[key]
      if (typeof n !== 'number' || !Number.isFinite(n) || n < min || n > max) return
    }
    if (
      Object.keys(l).some(
        (k) =>
          ![
            'id',
            'assetId',
            'name',
            'x',
            'y',
            'width',
            'height',
            'rotation',
            'opacity',
            'flipX',
            'flipY',
            'visible',
            'redrawNodeId',
          ].includes(k),
      )
    )
      return
    seen.add(l.id)
  }
  return structuredClone(value) as LayerComposition
}

export function compositionFromTask(task: ImageTask): LayerComposition | undefined {
  if (
    task.kind === 'audio' ||
    task.status !== 'succeeded' ||
    !['layers', 'cutout'].includes(task.imageOperation?.kind ?? '')
  )
    return
  const outputs = task.outputs ?? [],
    base = outputs.find((o) => o.role === 'base')
  if (!base || outputs.length < 2) return
  const layers = [
    base,
    ...outputs
      .filter((o) => o.role === 'foreground')
      .sort((a, b) => a.zIndex - b.zIndex || a.index - b.index),
  ].map((o, index): ImageLayer => {
    const b = o.bounds
    const cropped =
      index > 0 && b && (o.asset.width !== base.asset.width || o.asset.height !== base.asset.height)
    return {
      id: o.id,
      assetId: o.asset.id,
      name: o.name || (index === 0 ? '背景' : `图层 ${index}`),
      x: cropped ? b[0] / 1000 : 0,
      y: cropped ? b[1] / 1000 : 0,
      width: cropped ? (b[2] - b[0]) / 1000 : 1,
      height: cropped ? (b[3] - b[1]) / 1000 : 1,
      rotation: 0,
      opacity: 1,
      flipX: false,
      flipY: false,
      visible: true,
    }
  })
  return readLayerComposition({
    version: 1,
    taskId: task.id,
    width: base.asset.width,
    height: base.asset.height,
    layers,
  })
}
export function patchLayer(
  doc: LayerComposition,
  id: string,
  patch: Partial<ImageLayer>,
): LayerComposition {
  const next = {
    ...doc,
    layers: doc.layers.map((l) => (l.id === id ? { ...l, ...patch, id: l.id } : l)),
  }
  return readLayerComposition(next) ?? doc
}
export function reorderLayer(doc: LayerComposition, id: string, delta: number): LayerComposition {
  const index = doc.layers.findIndex((l) => l.id === id),
    next = index + delta
  if (index <= 0 || next <= 0 || next >= doc.layers.length) return doc
  const layers = [...doc.layers]
  ;[layers[index], layers[next]] = [layers[next], layers[index]]
  return { ...doc, layers }
}
