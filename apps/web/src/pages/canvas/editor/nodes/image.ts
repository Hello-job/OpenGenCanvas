import { readEditorDocument } from '@/pages/canvas/editor/image/recipes/editor-document'
import { isImageRecipe } from '@/pages/canvas/editor/image/recipes/catalog'
import { previewSize } from '@opengencanvas/client/lib/models/parameters'
import type { NodePolicy } from './policy'
import { readDraft, restoreDraft, serializeDraft, isRecord } from './draft-data'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import { readLayerComposition } from '@/pages/canvas/editor/image/layers/document'
import { readImageOperation } from '@/pages/canvas/editor/image/operations'

function readImageResult(value: unknown): ImageAsset | undefined {
  if (
    !isRecord(value) ||
    typeof value.id !== 'string' ||
    !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(value.id) ||
    !(
      value.contentType === 'image/png' ||
      value.contentType === 'image/jpeg' ||
      value.contentType === 'image/webp' ||
      value.contentType === 'image/gif' ||
      value.contentType === 'image/svg+xml'
    ) ||
    typeof value.width !== 'number' ||
    !Number.isInteger(value.width) ||
    value.width <= 0 ||
    value.width > 16384 ||
    typeof value.height !== 'number' ||
    !Number.isInteger(value.height) ||
    value.height <= 0 ||
    value.height > 16384 ||
    typeof value.byteSize !== 'number' ||
    !Number.isInteger(value.byteSize) ||
    value.byteSize <= 0 ||
    typeof value.createdAt !== 'string'
  )
    return undefined
  return {
    id: value.id,
    contentType: value.contentType,
    width: value.width,
    height: value.height,
    byteSize: value.byteSize,
    createdAt: value.createdAt,
    url: `/api/v1/image-assets/${value.id}`,
  }
}

export const imagePolicy: NodePolicy = {
  type: 'image',
  createData: () => ({ text: '', prompt: '' }),
  outputPort: 'image',
  referencePort: 'reference-image',
  defaultName: '图片节点',
  inputField: 'prompt',
  modelKind: 'image',
  acceptsInput: true,
  size: (node, catalog) =>
    previewSize(
      node.data.generation,
      catalog,
      node.data.layerComposition
        ? {
            ...node.data.result!,
            width: node.data.layerComposition.width,
            height: node.data.layerComposition.height,
          }
        : node.data.result,
      node.size,
    ),
  serialize: (node, taskId) => ({
    data: {
      ...serializeDraft(node).data,
      ...(node.data.imageBatch && { imageBatch: node.data.imageBatch }),
      ...(node.data.imageEditor && { imageEditor: node.data.imageEditor }),
      ...(node.data.imageRecipe ? { imageRecipe: structuredClone(node.data.imageRecipe) } : {}),
      ...(node.data.layerComposition
        ? { layerComposition: structuredClone(node.data.layerComposition) }
        : {}),
      ...(node.data.repaint ? { repaint: { ...node.data.repaint } } : {}),
      ...(node.data.imageOperation
        ? { imageOperation: structuredClone(node.data.imageOperation) }
        : {}),
      ...(node.data.outputSelection ? { outputSelection: { ...node.data.outputSelection } } : {}),
      ...(node.data.result ? { assetId: node.data.result.id } : {}),
    },
    ...(node.data.result ? { result: { ...node.data.result } } : {}),
    ...(taskId ? { taskId } : {}),
    ...(node.data.layerAssets ? { layerAssets: node.data.layerAssets } : {}),
  }),
  restore: (node) => ({
    ...restoreDraft(node),
    imageRecipe: node.data.imageRecipe,
    imageEditor: node.data.imageEditor,
    imageBatch: node.data.imageBatch,
    layerComposition: node.data.layerComposition,
    layerAssets: node.layerAssets,
    result: node.result?.contentType.startsWith('image/') ? node.result : undefined,
    repaint: node.data.repaint,
    imageOperation: node.data.imageOperation,
    outputSelection: node.data.outputSelection,
  }),
  clipboard: (data, catalog) => {
    const draft = readDraft(data, 'image', catalog)
    if (draft && isRecord(data)) {
      if (data.imageEditor !== undefined) {
        const doc = readEditorDocument(data.imageEditor)
        if (!doc) return null
        draft.imageEditor = doc
      }
      if (isRecord(data.imageBatch)) {
        const count = data.imageBatch.count
        if (typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > 8)
          return null
        draft.imageBatch = { count }
      }
      if (data.imageRecipe !== undefined) {
        if (!isImageRecipe(data.imageRecipe)) return null
        draft.imageRecipe = structuredClone(data.imageRecipe)
      }
      if (data.layerComposition !== undefined) {
        const doc = readLayerComposition(data.layerComposition)
        if (!doc) return null
        draft.layerComposition = doc
        if (Array.isArray(data.layerAssets)) {
          const assets = data.layerAssets.map(readImageResult)
          if (assets.some((asset) => !asset)) return null
          draft.layerAssets = assets.filter((asset) => asset !== undefined)
        }
      }
      const result = readImageResult(data.result)
      if (result) draft.result = result
      if (data.imageOperation !== undefined) {
        const operation = readImageOperation(data.imageOperation)
        if (!operation) return null
        draft.imageOperation = operation
      }
      if (isRecord(data.outputSelection) && !data.outputSelection.baseTaskId) {
        const { taskId, assetId } = data.outputSelection
        if (
          !result ||
          typeof taskId !== 'string' ||
          !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(taskId) ||
          assetId !== result?.id
        )
          return null
        draft.outputSelection = { taskId, assetId: result.id }
      }
      if (isRecord(data.repaint)) {
        const { sourceAssetId, inputAssetId } = data.repaint
        const uuid = /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i
        if (
          typeof sourceAssetId !== 'string' ||
          typeof inputAssetId !== 'string' ||
          !uuid.test(sourceAssetId) ||
          !uuid.test(inputAssetId) ||
          sourceAssetId === inputAssetId
        )
          return null
        draft.repaint = { sourceAssetId, inputAssetId }
      }
    }
    return draft
  },
}
