import { describe, expect, it } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { serializeCanvas, restoreCanvas } from '@/pages/canvas/editor/persistence'
import {
  compositionFromTask,
  patchLayer,
  reorderLayer,
  readLayerComposition,
} from '@/pages/canvas/editor/image/layers/document'
import { reconcileResults } from '@/pages/canvas/editor/image/task-cache'
import { imageInput } from '@/pages/canvas/editor/image/generation'
import { builtinModels } from '@tests/fixtures/models'

import { asset, layersTask } from '@tests/fixtures/layers'

describe('compact layer document', () => {
  it('keeps full-canvas PNG layers aligned when the provider omits names and bounds', () => {
    if (layersTask.kind !== 'image' || !layersTask.outputs) throw new Error('Missing layer outputs')
    const outputs = layersTask.outputs.map((o, i) => ({
      ...o,
      asset: { ...o.asset, width: 512, height: 256 },
      zIndex: i,
      name: '',
      bounds: undefined,
    }))
    const doc = compositionFromTask({ ...layersTask, outputs: outputs.reverse() })!
    expect(doc.layers.map((layer) => layer.assetId)).toEqual([
      asset(1).id,
      asset(2).id,
      asset(3).id,
    ])
    for (const layer of doc.layers)
      expect(layer).toMatchObject({ x: 0, y: 0, width: 1, height: 1, visible: true })
  })
  it('uses ordered output bounds and keeps the full base frame', () => {
    const doc = compositionFromTask(layersTask)!
    expect(doc.layers[0]).toMatchObject({ x: 0, y: 0, width: 1, height: 1 })
    expect(doc.layers[1]).toMatchObject({ x: 0.2, y: 0.2, width: 0.2, height: 0.4 })
    expect(reorderLayer(doc, doc.layers[1].id, 1).layers.map((l) => l.id)).toEqual([
      asset(1).id,
      asset(3).id,
      asset(2).id,
    ])
    expect(reorderLayer(doc, doc.layers[0].id, 1)).toBe(doc)
    expect(patchLayer(doc, doc.layers[1].id, { width: 0 })).toBe(doc)
  })
  it('rejects malformed dimensions, duplicate layers and embedded URLs', () => {
    const doc = compositionFromTask(layersTask)!
    expect(readLayerComposition({ ...doc, width: 4097 })).toBeUndefined()
    expect(readLayerComposition({ ...doc, layers: [doc.layers[0], doc.layers[0]] })).toBeUndefined()
    expect(
      readLayerComposition({
        ...doc,
        layers: [{ ...doc.layers[0], url: 'https://private.example/secret' }],
      }),
    ).toBeUndefined()
  })
  it('initializes a completed task once, preserves later edits through polling and refresh', () => {
    const editor = createCanvasEditor(builtinModels)
    editor.commands.add('image', { x: 0, y: 0 })
    const id = editor.read().nodes[0].id
    editor.images.acceptTask(id, layersTask)
    const doc = editor.read().nodes[0].data.layerComposition!
    const edited = patchLayer(doc, doc.layers[1].id, {
      rotation: 45,
      flipX: true,
      opacity: 0.5,
      visible: false,
    })
    editor.commands.setLayerComposition(id, edited)
    const state = { nodes: editor.read().nodes, edges: editor.read().edges }
    expect(reconcileResults(state, { [id]: layersTask.id }, { [layersTask.id]: layersTask })).toBe(
      state,
    )
    const saved = serializeCanvas(editor.read(), editor.images.read().nodeTasks)
    expect(saved.nodes[0].data.layerComposition).toEqual(edited)
    expect(saved.nodes[0].data).not.toHaveProperty('layerAssets')
    const restored = restoreCanvas(saved)
    expect(restored.nodes[0].data.layerComposition).toEqual(edited)
    expect(restored.nodes[0].data.layerAssets).toHaveLength(3)
    editor.commands.undo()
    expect(editor.read().nodes[0].data.layerComposition).toEqual(doc)
    editor.commands.redo()
    expect(editor.read().nodes[0].data.layerComposition).toEqual(edited)
  })
  it('extracts a layer and its source edge as one undo step; read-only cannot mutate', () => {
    const editor = createCanvasEditor(builtinModels)
    editor.commands.add('image', { x: 0, y: 0 })
    const id = editor.read().nodes[0].id
    editor.images.acceptTask(id, layersTask)
    const layer = editor.read().nodes[0].data.layerComposition!.layers[1]
    editor.commands.extractLayer(id, layer.id, { x: 700, y: 200 }, true)
    expect(editor.read().nodes).toHaveLength(2)
    expect(editor.read().nodes[0].data.layerComposition!.layers[1].visible).toBe(false)
    expect(editor.read().edges[0]).toMatchObject({ source: id, derived: true })
    editor.commands.undo()
    expect(editor.read().nodes).toHaveLength(1)
    expect(editor.read().nodes[0].data.layerComposition!.layers[1].visible).toBe(true)
    editor.commands.setWritable(false)
    editor.commands.extractLayer(id, layer.id)
    expect(editor.read().nodes).toHaveLength(1)
    expect(() => imageInput(editor.read(), builtinModels, id)).toThrow('请先合成')
  })
})
