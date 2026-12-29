import type { CropUploadInput } from '@/types/image-assets'
import { describe, expect, it, vi } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { createImageEditOperation } from '@/pages/canvas/editor/image/edit-operation'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import { createNodeProjection } from '@/pages/canvas/editor/flow-projection'

const asset: ImageAsset = {
  id: crypto.randomUUID(),
  url: '/source.png',
  width: 640,
  height: 360,
  byteSize: 100,
  contentType: 'image/png',
  createdAt: new Date().toISOString(),
}
function setup() {
  const editor = createCanvasEditor()
  editor.commands.add('image', { x: 0, y: 0 })
  editor.commands.add('video', { x: 800, y: 0 })
  const nodeId = editor.read().nodes[0].id
  editor.document.setState((state) => ({
    nodes: state.nodes.map((node, i) =>
      i === 0 ? { ...node, data: { ...node.data, result: asset } } : node,
    ),
    past: [],
  }))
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
  const result = { ...asset, id: crypto.randomUUID(), url: '/crop.png', width: 240, height: 240 }
  const upload = vi.fn<(input: CropUploadInput, blob: Blob) => Promise<ImageAsset>>(
    async () => result,
  )
  const operation = createImageEditOperation(
    editor,
    persistence,
    { nodeId, assetId: asset.id, hydration: editor.read().hydration },
    upload,
  )
  const exportBlob = vi.fn<() => Promise<Blob>>(
    async () => new Blob(['pixels'], { type: 'image/png' }),
  )
  return { editor, persistence, result, upload, operation, exportBlob }
}
describe('crop asset and result lifecycle', () => {
  it('keeps the source and unrelated Flow nodes stable, inserts one undoable persisted asset reference without a task', async () => {
    const f = setup(),
      original = f.editor.read().nodes
    const project = createNodeProjection(),
      presentation = { selectedId: null, measurements: {}, positions: {} }
    const before = project(original, presentation)
    const id = await f.operation.run(f.exportBlob)
    const after = f.editor.read().nodes
    expect(after).toHaveLength(3)
    expect(f.editor.read().edges).toHaveLength(1)
    expect(f.editor.read().edges[0]).toMatchObject({ source: original[0].id, target: id })
    expect(after[0]).toBe(original[0])
    expect(after[1]).toBe(original[1])
    expect(project(after, presentation)[0]).toBe(before[0])
    expect(f.editor.snapshot().nodes.find((n) => n.id === id)?.data.assetId).toBe(f.result.id)
    expect(f.editor.images.read().nodeTasks).toEqual({})
    expect(f.editor.read().past).toHaveLength(1)
    f.editor.commands.undo()
    expect(f.editor.read().nodes).toEqual(original)
    expect(f.editor.read().edges).toHaveLength(0)
    f.editor.commands.redo()
    expect(f.editor.read().nodes[2].id).toBe(id)
    expect(f.editor.snapshot().nodes[2].data.assetId).toBe(f.result.id)
  })
  it('retries an unknown upload with identical bytes and request ID; ignores edits to the export callback', async () => {
    const f = setup()
    f.upload.mockRejectedValueOnce(new TypeError('lost response'))
    await expect(f.operation.run(f.exportBlob)).rejects.toThrow('lost response')
    expect(f.editor.read().nodes).toHaveLength(2)
    await f.operation.run(f.exportBlob)
    expect(f.exportBlob).toHaveBeenCalledTimes(1)
    expect(f.persistence.beforeOperation).toHaveBeenCalledTimes(1)
    expect(f.upload.mock.calls[1]).toEqual(f.upload.mock.calls[0])
    expect(f.editor.read().nodes).toHaveLength(3)
  })
  it('retries failed saving without reuploading or inserting again', async () => {
    const f = setup()
    f.persistence.flush.mockRejectedValueOnce(new Error('save offline'))
    await expect(f.operation.run(f.exportBlob)).rejects.toThrow('save offline')
    expect(f.operation.inserted).toBe(true)
    await f.operation.run(f.exportBlob)
    expect(f.upload).toHaveBeenCalledTimes(1)
    expect(f.editor.read().nodes).toHaveLength(3)
    expect(f.editor.read().past).toHaveLength(1)
    f.editor.commands.undo()
    await expect(f.operation.run(f.exportBlob)).rejects.toThrow('撤销')
    expect(f.editor.read().nodes).toHaveLength(2)
  })
  it.each(['delete', 'readonly', 'reload', 'dispose', 'replace'] as const)(
    'rejects late results after %s',
    async (kind) => {
      const f = setup()
      let resolve!: (asset: ImageAsset) => void
      f.upload.mockImplementationOnce(
        () =>
          new Promise((done) => {
            resolve = done
          }),
      )
      const run = f.operation.run(f.exportBlob)
      await vi.waitFor(() => expect(f.upload).toHaveBeenCalled())
      const sourceId = f.editor.read().nodes[0].id
      if (kind === 'delete') f.editor.commands.removeNodes([sourceId])
      if (kind === 'readonly') f.editor.commands.setWritable(false)
      if (kind === 'reload') f.editor.commands.load(f.editor.snapshot())
      if (kind === 'dispose') f.operation.dispose()
      if (kind === 'replace')
        f.editor.document.setState((state) => ({
          nodes: state.nodes.map((node) =>
            node.id === sourceId ? { ...node, data: { ...node.data, result: f.result } } : node,
          ),
        }))
      resolve(f.result)
      await expect(run).rejects.toThrow(/画布编辑资格|原图已改变|编辑资格已失效/)
      expect(f.editor.read().nodes.some((node) => node.name.startsWith('裁剪-'))).toBe(false)
    },
  )
  it('does not report success when a lease is lost while flush is running', async () => {
    const f = setup()
    f.persistence.flush.mockImplementationOnce(async () => {
      f.editor.commands.setWritable(false)
    })
    await expect(f.operation.run(f.exportBlob)).rejects.toThrow('尚未确认保存')
    expect(f.editor.read().nodes).toHaveLength(3)
    expect(f.operation.inserted).toBe(true)
  })
  it('serializes double confirmation and forwards a lease conflict', async () => {
    const f = setup(),
      failure = new APIError(423, 'canvas_read_only')
    f.upload.mockRejectedValueOnce(failure)
    const run = f.operation.run(f.exportBlob)
    expect(await f.operation.run(f.exportBlob)).toBeUndefined()
    await expect(run).rejects.toThrow(/画布编辑资格|原图已改变|编辑资格已失效/)
    expect(f.persistence.rejectExternalWrite).toHaveBeenCalledWith(failure)
    expect(f.upload).toHaveBeenCalledTimes(1)
  })
})
