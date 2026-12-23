import { describe, expect, it, vi } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { createLayerMergeOperation } from '@/pages/canvas/editor/image/layers/operation'
import { patchLayer } from '@/pages/canvas/editor/image/layers/document'
import { layersTask, asset } from '@tests/fixtures/layers'

type Persistence = Parameters<typeof createLayerMergeOperation>[1]
type Upload = Parameters<typeof createLayerMergeOperation>[3]
describe('layer merge submission', () => {
  it('reuses the same document, bytes and upload request after an unknown response', async () => {
    const editor = createCanvasEditor()
    editor.commands.add('image', { x: 0, y: 0 })
    const id = editor.read().nodes[0].id
    editor.images.acceptTask(id, layersTask)
    const persistence = {
      beforeOperation: vi.fn<Persistence['beforeOperation']>().mockResolvedValue({
        canvasId: asset(11).id,
        canvasRevision: 1,
        sessionId: asset(12).id,
        leaseGeneration: 1,
      }),
      flush: vi.fn<Persistence['flush']>().mockResolvedValue(undefined),
      rejectExternalWrite: vi.fn<Persistence['rejectExternalWrite']>().mockResolvedValue(undefined),
    }
    const upload = vi
      .fn<Upload>()
      .mockRejectedValueOnce(new Error('lost response'))
      .mockResolvedValue(asset(10))
    const operation = createLayerMergeOperation(editor, persistence, id, upload),
      blob = new Blob(['png'], { type: 'image/png' }),
      exportBlob = vi.fn<() => Promise<Blob>>().mockResolvedValue(blob)
    await expect(operation.run(exportBlob)).rejects.toThrow('lost response')
    expect(operation.frozen).toBe(true)
    await operation.run(exportBlob)
    expect(upload.mock.calls[0]).toEqual(upload.mock.calls[1])
    expect(exportBlob).toHaveBeenCalledTimes(1)
    expect(editor.read().nodes[0].data.layerComposition).toBeDefined()
    expect(editor.read().nodes).toHaveLength(2)
    expect(editor.read().edges[0].derived).toBe(true)
    editor.commands.undo()
    await expect(operation.run(exportBlob)).rejects.toThrow('已删除或撤销')
    expect(upload).toHaveBeenCalledTimes(2)
  })
  it('rejects changed source documents before rasterization or upload', async () => {
    const editor = createCanvasEditor()
    editor.commands.add('image', { x: 0, y: 0 })
    const id = editor.read().nodes[0].id
    editor.images.acceptTask(id, layersTask)
    const persistence = {
      beforeOperation: vi.fn<Persistence['beforeOperation']>(),
      flush: vi.fn<Persistence['flush']>(),
      rejectExternalWrite: vi.fn<Persistence['rejectExternalWrite']>(),
    }
    const upload = vi.fn<Upload>(),
      operation = createLayerMergeOperation(editor, persistence, id, upload)
    const doc = editor.read().nodes[0].data.layerComposition!
    editor.commands.setLayerComposition(id, patchLayer(doc, doc.layers[1].id, { rotation: 90 }))
    const raster = vi.fn<() => Promise<Blob>>()
    await expect(operation.run(raster)).rejects.toThrow('图层已改变')
    expect(upload).not.toHaveBeenCalled()
    expect(raster).not.toHaveBeenCalled()
  })
})
