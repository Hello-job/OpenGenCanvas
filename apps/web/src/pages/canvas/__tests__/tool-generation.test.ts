import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { describe, expect, it, vi } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { builtinModels } from '@tests/fixtures/models'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type {
  ImageAsset,
  ImageTask,
  ImageTaskInput,
} from '@opengencanvas/client/types/image-generation'
import type { RepaintUploadInput } from '@/types/image-assets'
import { createImageToolOperation } from '@/pages/canvas/editor/image/tool-generation'
import { operationModels } from '@/pages/canvas/editor/image/operations'
import { repaintSettings } from '@/pages/canvas/editor/image/repaint/settings'
import { markedImagePrompt } from '@/pages/canvas/editor/image/recipes/catalog'

it('offers only published actions and keeps ordinary image models out of decomposition', () => {
  const seedream: ModelTemplate = {
    ...builtinModels[0],
    id: 'seedream',
    imageOperations: ['layers', 'cutout', 'expand'],
  }
  const nano: ModelTemplate = {
    ...builtinModels[1],
    id: 'nano',
    imageOperations: ['layers', 'cutout'],
  }
  const catalog = [...builtinModels, seedream, nano, { ...nano, canGenerate: false }]
  for (const kind of ['cutout', 'layers'] as const)
    expect(operationModels(catalog, kind).map((m) => m.id)).toEqual([seedream.id, nano.id])
  expect(operationModels(catalog, 'expand').map((m) => m.id)).toEqual([seedream.id])
})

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
  const operation = createImageToolOperation(
    editor,
    persistence,
    { nodeId, assetId: source.id, hydration: editor.read().hydration },
    generate,
    '打光',
  )
  const draft = { prompt: 'a blue hat', settings }
  return {
    editor,
    nodeId,
    source,
    persistence,
    generate,
    operation,
    draft,
  }
}

describe('image processing operation', () => {
  it('submits enhancement with the frozen source while leaving the source draft unchanged', async () => {
    const f = setup()
    const source = f.editor.read().nodes[0]
    const prompt = '保留皮肤纹理'
    await f.operation.run({ ...f.draft, prompt, imageRecipe: { id: 'enhance' } })
    expect(f.editor.read().nodes[0]).toBe(source)
    expect(f.generate.mock.calls[0][0]).toMatchObject({
      prompt: markedImagePrompt({ id: 'enhance' }, prompt),
      inputAssetIds: [f.source.id],
    })
  })

  it('accepts the same parameters after database key reordering', async () => {
    const { operation, draft, generate, persistence, editor } = setup()
    persistence.flush.mockImplementationOnce(async () => {
      editor.document.setState(({ nodes }) => ({
        nodes: nodes.map((node) => {
          const settings = node.data.generation
          if (node.id !== operation.nodeId || !settings) return node
          return {
            ...node,
            data: {
              ...node.data,
              generation: {
                ...settings,
                parameters: Object.fromEntries(Object.entries(settings.parameters).reverse()),
              },
            },
          }
        }),
      }))
    })
    await operation.run(draft)
    expect(generate).toHaveBeenCalledTimes(1)
  })

  it('rejects incompatible reference capabilities before inserting or saving a result', async () => {
    for (const patch of [{ maxImages: 0 }, { minImages: 2 }, { minVideos: 1 }]) {
      const f = setup()
      const before = f.editor.read().nodes
      f.editor.queryClient.setQueryData(f.editor.modelsKey, {
        models: builtinModels.map((model) => ({ ...model, ...patch })),
      })
      await expect(f.operation.run(f.draft)).rejects.toThrow('模型')
      expect(f.editor.read().nodes).toEqual(before)
      expect(f.persistence.beforeOperation).not.toHaveBeenCalled()
      expect(f.generate).not.toHaveBeenCalled()
    }
  })
  it('saves an independent result and source edge before submitting one reference-image task', async () => {
    const f = setup(),
      original = f.editor.read().nodes
    const id = await f.operation.run(f.draft)
    expect(f.editor.read().nodes.slice(0, 2)).toEqual(original)
    expect(f.editor.read().edges).toEqual([
      expect.objectContaining({ source: f.nodeId, target: id }),
    ])
    expect(f.generate.mock.calls[0][0]).toMatchObject({
      nodeId: id,
      prompt: f.draft.prompt,
      inputAssetIds: [f.source.id],
    })
    expect(f.persistence.flush.mock.invocationCallOrder[0]).toBeLessThan(
      f.generate.mock.invocationCallOrder[0],
    )
    expect(f.editor.read().past).toHaveLength(1)
    f.editor.commands.undo()
    expect(f.editor.read().nodes).toEqual(original)
    f.editor.commands.redo()
    expect(f.editor.images.read().nodeTasks[id!]).toBeTruthy()
    expect(f.generate).toHaveBeenCalledTimes(1)
  })
  it('reuses the same request and node after an unknown submission response', async () => {
    const f = setup()
    f.generate.mockRejectedValueOnce(new TypeError('lost response'))
    await expect(f.operation.run(f.draft)).rejects.toThrow('lost response')
    const first = structuredClone(f.generate.mock.calls[0][0])
    await f.operation.run({ ...f.draft, prompt: 'changed draft' })
    expect(f.generate.mock.calls[1][0]).toEqual(first)
    expect(f.editor.read().nodes).toHaveLength(3)
    expect(f.editor.read().edges).toHaveLength(1)
  })
  it('does not submit when the result save fails, and resumes the same node', async () => {
    const f = setup()
    f.persistence.flush.mockRejectedValueOnce(new Error('save failed'))
    await expect(f.operation.run(f.draft)).rejects.toThrow('save failed')
    expect(f.generate).not.toHaveBeenCalled()
    await f.operation.run(f.draft)
    expect(f.generate).toHaveBeenCalledTimes(1)
    expect(f.editor.read().nodes).toHaveLength(3)
  })
  it('only retries saving after a task is already accepted', async () => {
    const f = setup()
    f.persistence.flush
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(new Error('final save failed'))
    await expect(f.operation.run(f.draft)).rejects.toThrow('final save failed')
    await f.operation.run(f.draft)
    expect(f.generate).toHaveBeenCalledTimes(1)
  })
  it('does not retry a definite rejection', async () => {
    const f = setup()
    f.generate.mockRejectedValueOnce(new APIError(400, 'invalid_image_generation'))
    await expect(f.operation.run(f.draft)).rejects.toThrow(/.+/)
    expect(f.operation.rejected).toBe(true)
    await expect(f.operation.run(f.draft)).rejects.toThrow('请求被拒绝')
    expect(f.generate).toHaveBeenCalledTimes(1)
  })
  it('rejects changed ownership, deleted sources and changed source assets before creating work', async () => {
    for (const mutation of ['readonly', 'deleted', 'changed', 'hydration'] as const) {
      const f = setup()
      if (mutation === 'readonly') f.editor.session.setState({ writable: false })
      if (mutation === 'deleted') f.editor.commands.removeNodes([f.nodeId])
      if (mutation === 'changed')
        f.editor.document.setState((state) => ({
          nodes: state.nodes.map((node) =>
            node.id === f.nodeId
              ? {
                  ...node,
                  data: { ...node.data, result: { ...f.source, id: crypto.randomUUID() } },
                }
              : node,
          ),
        }))
      if (mutation === 'hydration')
        f.editor.session.setState({ hydration: f.editor.read().hydration + 1 })
      await expect(f.operation.run(f.draft)).rejects.toThrow(/.+/)
      expect(f.generate).not.toHaveBeenCalled()
    }
  })
  it('does not recreate a result removed while saving', async () => {
    const f = setup()
    f.persistence.flush.mockImplementationOnce(async () => {
      f.editor.commands.undo()
    })
    await expect(f.operation.run(f.draft)).rejects.toThrow('结果节点')
    await expect(f.operation.run(f.draft)).rejects.toThrow('结果节点')
    expect(f.editor.read().nodes).toHaveLength(2)
    expect(f.generate).not.toHaveBeenCalled()
  })
  it('rejects invalid models and ignores duplicate clicks while saving', async () => {
    const f = setup()
    await expect(f.operation.run({ ...f.draft, settings: undefined })).rejects.toThrow('模型')
    let release!: () => void
    f.persistence.flush.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
    )
    const first = f.operation.run(f.draft)
    await vi.waitFor(() => expect(f.persistence.flush).toHaveBeenCalled())
    expect(await f.operation.run(f.draft)).toBeUndefined()
    release()
    await first
    expect(f.generate).toHaveBeenCalledTimes(1)
  })
})
