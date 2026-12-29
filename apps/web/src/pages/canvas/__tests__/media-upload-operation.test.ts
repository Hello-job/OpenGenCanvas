import { describe, expect, it, vi } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { createMediaUploadOperation } from '@/pages/canvas/editor/media/upload-operation'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { MediaUploadInput } from '@/types/media'

function fixture() {
  const editor = createCanvasEditor()
  editor.commands.add('text', { x: 0, y: 0 })
  editor.document.setState({ past: [] })
  const persistence = {
    beforeOperation: vi.fn<CanvasSaveController['beforeOperation']>(async () => ({
      canvasId: crypto.randomUUID(),
      sessionId: crypto.randomUUID(),
      canvasRevision: 1,
      leaseGeneration: 1,
    })),
    flush: vi.fn<CanvasSaveController['flush']>(async () => {}),
    rejectExternalWrite: vi.fn<CanvasSaveController['rejectExternalWrite']>(
      async (_error: unknown) => {},
    ),
  }
  const asset: ImageAsset = {
    id: crypto.randomUUID(),
    url: '/image.png',
    width: 100,
    height: 100,
    byteSize: 10,
    contentType: 'image/png',
    createdAt: new Date().toISOString(),
  }
  const upload = vi.fn<(input: MediaUploadInput, file: Blob) => Promise<ImageAsset>>(
    async () => asset,
  )
  const file = new File(['png'], 'image.png', { type: 'image/png' })
  const operation = createMediaUploadOperation(
    editor,
    persistence,
    file,
    { x: 100, y: 200 },
    upload,
  )
  return { editor, persistence, upload, operation, file, asset }
}
describe('media import lifecycle', () => {
  it('keeps unrelated nodes stable and stores only the asset ID with one undo step', async () => {
    const f = fixture(),
      original = f.editor.read().nodes[0]
    const id = await f.operation.run()
    expect(f.editor.read().nodes[0]).toBe(original)
    expect(f.editor.snapshot().nodes.find((n) => n.id === id)?.data.assetId).toBe(f.asset.id)
    expect(f.editor.read().past).toHaveLength(1)
    f.editor.commands.undo()
    expect(f.editor.read().nodes).toEqual([original])
    f.editor.commands.redo()
    expect(f.editor.read().nodes[1].id).toBe(id)
  })
  it('reuses the exact request and file after an unknown upload response', async () => {
    const f = fixture()
    f.upload.mockRejectedValueOnce(new TypeError('lost response'))
    await expect(f.operation.run()).rejects.toThrow('lost response')
    await f.operation.run()
    expect(f.upload.mock.calls[1]).toEqual(f.upload.mock.calls[0])
    expect(f.persistence.beforeOperation).toHaveBeenCalledTimes(1)
  })
  it('does not reupload on save retry or resurrect an undone node', async () => {
    const f = fixture()
    f.persistence.flush.mockRejectedValueOnce(new Error('offline'))
    await expect(f.operation.run()).rejects.toThrow('offline')
    await f.operation.run()
    expect(f.upload).toHaveBeenCalledTimes(1)
    f.editor.commands.undo()
    await expect(f.operation.run()).rejects.toThrow('撤销')
  })
  it.each(['dispose', 'readonly', 'reload'] as const)(
    'rejects late response after %s',
    async (kind) => {
      const f = fixture()
      let resolve!: (asset: ImageAsset) => void
      f.upload.mockImplementationOnce(
        () =>
          new Promise((done) => {
            resolve = done
          }),
      )
      const run = f.operation.run()
      await vi.waitFor(() => expect(f.upload).toHaveBeenCalled())
      if (kind === 'dispose') f.operation.dispose()
      if (kind === 'readonly') f.editor.commands.setWritable(false)
      if (kind === 'reload') f.editor.commands.load(f.editor.snapshot())
      resolve(f.asset)
      await expect(run).rejects.toThrow('编辑资格')
      expect(f.editor.read().nodes).toHaveLength(1)
    },
  )
})
