import { describe, expect, it, vi } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { createNodeProjection } from '@/pages/canvas/editor/flow-projection'
import { builtinModels } from '@tests/fixtures/models'
import { imagePolicy } from '@/pages/canvas/editor/nodes/image'
import { imageInput } from '@/pages/canvas/editor/image/generation'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type {
  ImageAsset,
  ImageTask,
  ImageTaskInput,
} from '@opengencanvas/client/types/image-generation'
import type { RepaintUploadInput } from '@/types/image-assets'
import { createRepaintOperation } from '@/pages/canvas/editor/image/repaint/operation'
import { repaintSettings, repaintModels } from '@/pages/canvas/editor/image/repaint/settings'

function setup() {
  const editor = createCanvasEditor(builtinModels)
  editor.commands.add('image', { x: 0, y: 0 })
  editor.commands.add('video', { x: 800, y: 0 })
  const nodeId = editor.read().nodes[0].id
  const source: ImageAsset = {
    id: crypto.randomUUID(),
    url: '/source.png',
    width: 640,
    height: 360,
    byteSize: 100,
    contentType: 'image/png',
    createdAt: new Date().toISOString(),
  }
  const settings = repaintSettings(builtinModels[0], undefined, 640 / 360)
  editor.document.setState((s) => ({
    nodes: s.nodes.map((n, i) =>
      i === 0 ? { ...n, data: { ...n.data, result: source, generation: settings } } : n,
    ),
    past: [],
  }))
  const reference = { ...source, id: crypto.randomUUID(), url: '/mask.png' }
  const persistence = {
    beforeOperation: vi.fn<
      () => Promise<
        Pick<RepaintUploadInput, 'canvasId' | 'canvasRevision' | 'sessionId' | 'leaseGeneration'>
      >
    >(async () => ({
      canvasId: crypto.randomUUID(),
      canvasRevision: 1,
      sessionId: crypto.randomUUID(),
      leaseGeneration: 1,
    })),
    flush: vi.fn<() => Promise<void>>(async () => {}),
    rejectExternalWrite: vi.fn<(error: unknown) => Promise<void>>(async (_e: unknown) => {}),
  }
  const upload = vi.fn<(input: RepaintUploadInput, blob: Blob) => Promise<ImageAsset>>(
    async () => reference,
  )
  const generate = vi.fn<(input: ImageTaskInput) => Promise<ImageTask>>(async (input) => ({
    ...input,
    id: crypto.randomUUID(),
    modelName: 'Seedream',
    status: 'queued',
    progress: 0,
    errorCode: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }))
  const operation = createRepaintOperation(
    editor,
    persistence,
    { nodeId, assetId: source.id, hydration: editor.read().hydration },
    upload,
    generate,
  )
  const exportBlob = vi.fn<() => Promise<Blob>>(
    async () => new Blob(['pixels'], { type: 'image/png' }),
  )
  const draft = { prompt: 'a blue hat', settings }
  return {
    editor,
    nodeId,
    source,
    reference,
    persistence,
    upload,
    generate,
    operation,
    exportBlob,
    draft,
  }
}

describe('repaint operation', () => {
  it('keeps source/unrelated projections stable, persists independent inputs and creates one undoable result and edge', async () => {
    const f = setup(),
      original = f.editor.read().nodes,
      project = createNodeProjection(),
      presentation = { selectedId: null, measurements: {}, positions: {} }
    const before = project(original, presentation)
    const id = await f.operation.run(f.draft, f.exportBlob)
    const node = f.editor.read().nodes.find((n) => n.id === id)!
    expect(f.editor.read().nodes[0]).toBe(original[0])
    expect(f.editor.read().nodes[1]).toBe(original[1])
    expect(project(f.editor.read().nodes, presentation)[0]).toBe(before[0])
    expect(f.editor.read().past).toHaveLength(1)
    expect(f.editor.read().edges).toHaveLength(1)
    expect(node.data.repaint).toEqual({ sourceAssetId: f.source.id, inputAssetId: f.reference.id })
    const saved = f.editor.snapshot().nodes.find((n) => n.id === id)!
    expect(imagePolicy.restore(saved).repaint).toEqual(node.data.repaint)
    expect(f.generate.mock.calls[0][0].inputAssetIds).toEqual([f.reference.id])
    expect(f.generate.mock.calls[0][0].prompt).toBe('[ImageTool:v1:repaint]\na blue hat')
    const taskId = f.editor.images.read().nodeTasks[id!]
    f.editor.commands.undo()
    expect(f.editor.read().nodes).toEqual(original)
    expect(f.editor.read().edges).toHaveLength(0)
    f.editor.images.receiveTasks([
      {
        ...f.editor.images.read().tasks[taskId],
        kind: 'image',
        status: 'succeeded',
        result: { ...f.reference, id: crypto.randomUUID() },
      },
    ])
    expect(f.editor.read().nodes).toHaveLength(2)
    f.editor.commands.redo()
    expect(f.editor.read().nodes).toHaveLength(3)
    expect(f.editor.images.read().nodeTasks[id!]).toBe(taskId)
    expect(f.generate).toHaveBeenCalledTimes(1)
  })
  it('retries an unknown upload using identical bytes/id, without exporting again', async () => {
    const f = setup()
    f.upload.mockRejectedValueOnce(new TypeError('offline'))
    await expect(f.operation.run(f.draft, f.exportBlob)).rejects.toThrow('offline')
    await f.operation.run({ ...f.draft, prompt: 'changed' }, f.exportBlob)
    expect(f.exportBlob).toHaveBeenCalledTimes(1)
    expect(f.upload.mock.calls[0]).toEqual(f.upload.mock.calls[1])
    expect(f.editor.read().nodes[2].data.prompt).toBe('a blue hat')
  })
  it('does not generate before save succeeds or duplicate nodes when retrying save', async () => {
    const f = setup()
    f.persistence.flush.mockRejectedValueOnce(new Error('save failed'))
    await expect(f.operation.run(f.draft, f.exportBlob)).rejects.toThrow('save failed')
    expect(f.generate).not.toHaveBeenCalled()
    expect(f.operation.phase).toBe('save')
    await f.operation.run(f.draft, f.exportBlob)
    expect(f.upload).toHaveBeenCalledTimes(1)
    expect(f.editor.read().nodes).toHaveLength(3)
  })
  it('retains the exact generation request on a lost response and never resubmits an accepted task', async () => {
    const f = setup()
    f.generate.mockRejectedValueOnce(new TypeError('response lost'))
    await expect(f.operation.run(f.draft, f.exportBlob)).rejects.toThrow('response lost')
    const id = f.editor.read().nodes[2].id
    expect(f.editor.images.read().submissions[id]?.retryable).toBe(true)
    // Second run: the final flush after acceptance fails.
    f.persistence.flush
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new Error('final save failed'))
    await expect(f.operation.run(f.draft, f.exportBlob)).rejects.toThrow('final save failed')
    expect(f.generate.mock.calls[0]).toEqual(f.generate.mock.calls[1])
    await f.operation.run(f.draft, f.exportBlob)
    expect(f.generate).toHaveBeenCalledTimes(2)
    expect(f.upload).toHaveBeenCalledTimes(1)
  })
  it.each(['delete', 'replace', 'readonly', 'reload', 'dispose'] as const)(
    'rejects a late upload after %s',
    async (kind) => {
      const f = setup()
      let resolve!: (a: ImageAsset) => void
      f.upload.mockImplementationOnce(
        () =>
          new Promise((done) => {
            resolve = done
          }),
      )
      const pending = f.operation.run(f.draft, f.exportBlob)
      await vi.waitFor(() => expect(f.upload).toHaveBeenCalled())
      if (kind === 'delete') f.editor.commands.removeNodes([f.nodeId])
      if (kind === 'replace')
        f.editor.document.setState((s) => ({
          nodes: s.nodes.map((n) =>
            n.id === f.nodeId ? { ...n, data: { ...n.data, result: f.reference } } : n,
          ),
        }))
      if (kind === 'readonly') f.editor.session.setState({ writable: false })
      if (kind === 'reload') f.editor.session.setState({ hydration: f.editor.read().hydration + 1 })
      if (kind === 'dispose') f.operation.dispose()
      resolve(f.reference)
      await expect(pending).rejects.toThrow(/资格|原图/)
      expect(f.generate).not.toHaveBeenCalled()
      expect(f.editor.read().nodes.every((n) => !n.data.repaint)).toBe(true)
    },
  )
  it('does not resurrect an undone result or submit after lease loss during saving', async () => {
    const f = setup()
    f.persistence.flush.mockRejectedValueOnce(new Error('offline'))
    await expect(f.operation.run(f.draft, f.exportBlob)).rejects.toThrow('offline')
    f.editor.commands.undo()
    await expect(f.operation.run(f.draft, f.exportBlob)).rejects.toThrow('撤销')
    expect(f.generate).not.toHaveBeenCalled()
    const g = setup()
    g.persistence.flush.mockImplementationOnce(async () => {
      g.editor.session.setState({ writable: false })
    })
    await expect(g.operation.run(g.draft, g.exportBlob)).rejects.toThrow('资格')
    expect(g.generate).not.toHaveBeenCalled()
  })
  it('does not leak drawing edits to ordinary model settings or accept invalid prompts/models', async () => {
    const f = setup()
    await expect(f.operation.run({ ...f.draft, prompt: '' }, f.exportBlob)).rejects.toThrow(
      '提示词',
    )
    expect(f.upload).not.toHaveBeenCalled()
    expect(repaintModels(builtinModels).every((m) => m.kind === 'image' && m.canGenerate)).toBe(
      true,
    )
    const next = repaintSettings(builtinModels[1], f.draft.settings, 1)
    next.parameters.resolution = 'unsupported'
    await expect(f.operation.run({ prompt: 'x', settings: next }, f.exportBlob)).rejects.toThrow(
      '参数',
    )
    expect(f.editor.read().nodes[0].data.generation).toEqual(f.draft.settings)
  })
  it('repaint generation uses its archived reference even if provenance edges/source later change', async () => {
    const f = setup()
    const id = await f.operation.run(f.draft, f.exportBlob)
    f.editor.commands.removeNodes([f.nodeId])
    expect(imageInput(f.editor.read(), builtinModels, id!).inputAssetIds).toEqual([f.reference.id])
  })
  it('forwards write conflicts and prevents double clicks', async () => {
    const f = setup()
    f.upload.mockRejectedValueOnce(new APIError(423, 'canvas_read_only'))
    const first = f.operation.run(f.draft, f.exportBlob)
    expect(await f.operation.run(f.draft, f.exportBlob)).toBeUndefined()
    await expect(first).rejects.toThrow('编辑资格')
    expect(f.persistence.rejectExternalWrite).toHaveBeenCalled()
    expect(f.upload).toHaveBeenCalledTimes(1)
  })
})
