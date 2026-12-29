import { describe, expect, it, vi } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { CropUploadInput } from '@/types/image-assets'
import {
  createGridSplitOperation,
  type GridResult,
} from '@/pages/canvas/editor/image/grid-split/operation'

function fixture() {
  const editor = createCanvasEditor()
  editor.commands.add('image', { x: 0, y: 0 })
  const source = editor.read().nodes[0]
  const asset: ImageAsset = {
    id: crypto.randomUUID(),
    url: '/source.png',
    width: 640,
    height: 360,
    byteSize: 100,
    contentType: 'image/png',
    createdAt: new Date().toISOString(),
  }
  editor.document.setState({
    nodes: [{ ...source, data: { ...source.data, result: asset } }],
    past: [],
    future: [],
  })
  const persistence = {
    beforeOperation: vi.fn<
      () => Promise<
        Pick<CropUploadInput, 'canvasId' | 'canvasRevision' | 'sessionId' | 'leaseGeneration'>
      >
    >(async () => ({
      canvasId: crypto.randomUUID(),
      canvasRevision: 1,
      sessionId: crypto.randomUUID(),
      leaseGeneration: 1,
    })),
    flush: vi.fn<() => Promise<void>>(async () => {}),
    rejectExternalWrite: vi.fn<(error: unknown) => Promise<void>>(async (_error: unknown) => {}),
  }
  const upload = vi.fn<(input: CropUploadInput, blob: Blob) => Promise<ImageAsset>>(
    async (_input: CropUploadInput, _blob: Blob): Promise<ImageAsset> => ({
      ...asset,
      id: crypto.randomUUID(),
      width: 320,
      height: 180,
    }),
  )
  const operation = createGridSplitOperation(
    editor,
    persistence,
    { nodeId: source.id, assetId: asset.id, hydration: editor.read().hydration },
    upload,
  )
  const exportImages = vi.fn<() => Promise<GridResult[]>>(async () =>
    [1, 3].map((id) => ({
      id: String(id),
      blob: new Blob(['pixels'], { type: 'image/png' }),
      width: 320,
      height: 180,
    })),
  )
  return { editor, source, asset, persistence, upload, operation, exportImages }
}
describe('grid split upload and document transaction', () => {
  it('keeps the source, saves independent assets and edges in one undoable group', async () => {
    const f = fixture(),
      original = f.editor.read().nodes[0]
    const groupId = await f.operation.run(2, 2, f.exportImages)
    const nodes = f.editor.read().nodes,
      group = nodes.find((n) => n.id === groupId)!
    expect(nodes).toHaveLength(4)
    expect(nodes[0]).toBe(original)
    expect(group.data.storyboard?.slots.filter(Boolean)).toHaveLength(2)
    expect(group.data.storyboard?.slots.slice(2)).toEqual([null, null])
    expect(f.editor.read().edges).toHaveLength(2)
    expect(f.editor.snapshot().nodes.filter((n) => n.data.assetId)).toHaveLength(3)
    expect(f.editor.read().past).toHaveLength(1)
    const saved = f.editor.snapshot()
    f.editor.commands.undo()
    expect(f.editor.read().nodes).toEqual([original])
    f.editor.commands.redo()
    expect(f.editor.snapshot()).toEqual(saved)
    expect(f.editor.images.read().nodeTasks).toEqual({})
  })
  it('never inserts a partial group and retries failed uploads with identical IDs and bytes', async () => {
    const f = fixture()
    f.upload
      .mockResolvedValueOnce({ ...f.asset, id: crypto.randomUUID() })
      .mockRejectedValueOnce(new TypeError('lost response'))
    await expect(f.operation.run(2, 2, f.exportImages)).rejects.toThrow('lost response')
    expect(f.editor.read().nodes).toHaveLength(1)
    expect(f.editor.read().past).toHaveLength(0)
    await f.operation.run(3, 3, f.exportImages)
    expect(f.upload).toHaveBeenCalledTimes(3)
    expect(f.upload.mock.calls[2]).toEqual(f.upload.mock.calls[1])
    expect(f.exportImages).toHaveBeenCalledTimes(1)
    expect(f.persistence.beforeOperation).toHaveBeenCalledTimes(1)
    expect(f.editor.read().nodes.find((n) => n.type === 'storyboard')?.data.storyboard?.rows).toBe(
      2,
    )
  })
  it('retries saving without reuploading and cannot resurrect an undone result', async () => {
    const f = fixture()
    f.persistence.flush.mockRejectedValueOnce(new Error('offline'))
    await expect(f.operation.run(2, 2, f.exportImages)).rejects.toThrow('offline')
    await f.operation.run(2, 2, f.exportImages)
    expect(f.upload).toHaveBeenCalledTimes(2)
    expect(f.editor.read().past).toHaveLength(1)
    f.editor.commands.undo()
    await expect(f.operation.run(2, 2, f.exportImages)).rejects.toThrow('撤销')
    expect(f.editor.read().nodes).toHaveLength(1)
  })
  it.each(['delete', 'reload', 'readonly', 'dispose'] as const)(
    'rejects late upload completion after %s',
    async (kind) => {
      const f = fixture()
      let resolve!: (asset: ImageAsset) => void
      f.upload.mockImplementationOnce(
        () =>
          new Promise((done) => {
            resolve = done
          }),
      )
      const run = f.operation.run(2, 2, f.exportImages)
      await vi.waitFor(() => expect(f.upload).toHaveBeenCalled())
      if (kind === 'delete') f.editor.commands.removeNodes([f.source.id])
      if (kind === 'reload') f.editor.commands.load(f.editor.snapshot())
      if (kind === 'readonly') f.editor.commands.setWritable(false)
      if (kind === 'dispose') f.operation.dispose()
      resolve(f.asset)
      await expect(run).rejects.toThrow(/编辑资格|原图/)
      expect(f.editor.read().nodes.some((n) => n.type === 'storyboard')).toBe(false)
      expect(f.upload).toHaveBeenCalledTimes(1)
    },
  )
})
