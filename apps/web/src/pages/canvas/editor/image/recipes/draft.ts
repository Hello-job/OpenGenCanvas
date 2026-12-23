import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { imageResultPosition } from '../result-position'
import { repaintModels, repaintSettings } from '../repaint/settings'
import { presetRatio, recipeLabels, type ImageRecipe } from './catalog'

export function insertRecipeDraft(
  editor: CanvasEditor,
  sourceId: string,
  assetId: string,
  recipe: ImageRecipe,
  prompt = '',
) {
  const state = editor.read()
  const source = state.nodes.find((n) => n.id === sourceId)
  if (!state.writable || source?.type !== 'image' || source.data.result?.id !== assetId)
    throw new Error('原图或画布编辑资格已改变')
  if (state.nodes.length >= 1000 || state.edges.length >= 4000)
    throw new Error('画布节点或连线已达上限')
  const asset = source.data.result
  const models = repaintModels(state.catalog)
  const model = models.find((m) => m.id === source.data.generation?.modelId) ?? models[0]
  const node: CanvasNode = {
    id: crypto.randomUUID(),
    type: 'image',
    schemaVersion: 1,
    name: recipeLabels[recipe.id],
    position: { x: 0, y: 0 },
    data: {
      text: '',
      prompt,
      imageRecipe: structuredClone(recipe),
      generation: model
        ? repaintSettings(
            model,
            source.data.generation,
            presetRatio(recipe.id, asset.width / asset.height),
          )
        : undefined,
    },
  }
  node.position = imageResultPosition(source, node, state.nodes, state.catalog)
  editor.commands.insertNode(node, sourceId)
  return node.id
}
