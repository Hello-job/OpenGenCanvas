import { expect, it } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { readEditorDocument } from '@/pages/canvas/editor/image/recipes/editor-document'
import { prepareBatch } from '@/pages/canvas/editor/image/recipes/batch'
import { builtinModels } from '@tests/fixtures/models'

it('keeps layer asset IDs and rejects a clipboard source URL', () => {
  const base = { version: 1, width: 220, height: 120, aspect: 'custom', background: '#ffffff' }
  const layer = {
    id: 'layer-one',
    type: 'image',
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    stroke: 'transparent',
    strokeWidth: 0,
    assetId: crypto.randomUUID(),
  }
  const doc = { ...base, elements: [layer] }
  expect(readEditorDocument(doc)).toEqual(doc)
  expect(
    readEditorDocument({ ...base, elements: [{ ...layer, url: 'https://example.com/image' }] }),
  ).toBeUndefined()
  expect(readEditorDocument({ ...base, elements: [layer, layer] })).toBeUndefined()
})

it('preserves recipe inputs and reuses a prepared batch until its receipt arrives', () => {
  const model = { ...builtinModels[0], maxCanvasOutputs: 4 }
  const editor = createCanvasEditor([model])
  editor.commands.add('image', { x: 0, y: 0 })
  const source = editor.read().nodes[0]
  editor.commands.add('image', { x: 600, y: 0 })
  const target = editor.read().nodes[1]
  editor.commands.connect(source.id, target.id)
  editor.commands.setImageRecipe(target.id, { id: 'multi_camera_nine_grid' })
  editor.commands.setImageBatch(target.id, { count: 3 })
  const batch = editor.commands.prepareImageBatch(target.id)
  expect(editor.commands.prepareImageBatch(target.id)).toEqual(batch)
  const state = editor.read()
  for (const id of batch.nodeIds) {
    expect(state.nodes.find((n) => n.id === id)?.data.imageRecipe?.id).toBe(
      'multi_camera_nine_grid',
    )
    expect(state.edges.find((e) => e.source === source.id && e.target === id)).toBeDefined()
  }
  expect(() => prepareBatch(state, target, 5, [model])).toThrow('不支持该批量输出设置')
})
