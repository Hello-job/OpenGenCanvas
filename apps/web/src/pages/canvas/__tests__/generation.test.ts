import { describe, expect, it } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { cinemaStylePresets } from '@/constants/cinema-kit'
import { parseClipboardNode } from '@/pages/canvas/editor/clipboard'
import { imageInput } from '@/pages/canvas/editor/image/generation'
import { previewSize } from '@opengencanvas/client/lib/models/parameters'
import { builtinModels } from '@tests/fixtures/models'
import type { ImageTask } from '@opengencanvas/client/types/image-generation'

const task = (nodeId: string, id = '11111111-1111-4111-8111-111111111111'): ImageTask => ({
  id,
  nodeId,
  requestId: crypto.randomUUID(),
  modelId: builtinModels[0].id,
  modelName: 'Seedream',
  templateRevision: builtinModels[0].revision,
  prompt: 'old prompt',
  parameters: { ratio: '16:9', resolution: '2K' },
  inputAssetIds: [],
  status: 'succeeded',
  progress: 100,
  errorCode: '',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  result: {
    id,
    url: `/api/v1/image-assets/${id}`,
    width: 640,
    height: 360,
    byteSize: 1000,
    contentType: 'image/png',
    createdAt: new Date().toISOString(),
  },
})
function fixture() {
  const store = createCanvasEditor(builtinModels)
  store.commands.add('image', { x: 0, y: 0 })
  const id = store.read().nodes[0].id
  store.commands.setModel(id, builtinModels[0].id)
  store.commands.edit(id, 'new prompt')
  return { store, id }
}
describe('image generation boundaries', () => {
  it('keeps media and connection geometry aligned to the existing image when parameters change', () => {
    const { store, id } = fixture()
    store.commands.setParameter(id, 'ratio', '9:16')
    const node = store.read().nodes[0]
    expect(previewSize(node.data.generation, builtinModels, { width: 640, height: 360 })).toEqual({
      width: 480,
      height: 270,
    })
  })
  it('composes ordered text inputs and owned asset references, preserving model parameters', () => {
    const { store, id } = fixture()
    store.commands.add('text', { x: 0, y: 0 })
    const text = store.read().selectedId!
    store.commands.edit(text, 'reference text')
    store.commands.connect(text, id)
    store.images.restoreTask(task('old'), { x: 0, y: 0 })
    store.commands.connect(store.read().selectedId!, id)
    const input = imageInput(store.read(), builtinModels, id)
    expect(input.prompt).toBe('reference text\n\nnew prompt')
    expect(input.inputAssetIds).toEqual([task('old').result!.id])
    expect(input.parameters).toEqual({ ratio: '16:9', resolution: '2K' })
  })
  it('combines camera, palette and style independently of image model parameters', () => {
    const { store, id } = fixture()
    const imageRecipe = {
      id: 'custom',
      camera: { enabled: true, body: 'cinema_film', lens: 'auto', focal: 'auto', aperture: 'auto' },
    } as const
    const palette = { name: '暮色', colors: ['#123456', '#fedcba'] }
    store.commands.setImageRecipe(id, imageRecipe)
    store.commands.setCinemaLook(id, { palette, style: '复古对称美学' })
    expect(imageInput(store.read(), builtinModels, id)).toMatchObject({
      imageRecipe,
      prompt:
        '[ImageTool:v1:custom]\nnew prompt\n\n配色：暮色（#123456、#fedcba）\n\n画面风格：复古对称美学。以居中的正面机位和对称构图组织画面。布置层次清晰的舞台式场景，用柔和均匀的布光保留道具、服装和手工布景的细节。',
      parameters: { ratio: '16:9', resolution: '2K' },
    })

    store.commands.setCinemaLook(id, { palette, style: undefined })
    const node = store.read().nodes[0]
    expect(node.data.cinemaLook).toStrictEqual({ palette })
    store.commands.duplicate(id)
    expect(store.read().nodes.find((item) => item.id !== id)?.data.cinemaLook).toEqual({ palette })
  })
  it.each(cinemaStylePresets)(
    'uses the color direction for $name only without a palette',
    (preset) => {
      const { store, id } = fixture()
      const style = preset.name
      const visual = '画面风格：' + style + '。' + preset.visual
      const palette = { name: '自定义', colors: ['#123456'] }
      store.commands.setCinemaLook(id, { style })
      expect(imageInput(store.read(), builtinModels, id).prompt).toBe(
        'new prompt\n\n' + visual + preset.color,
      )
      store.commands.setCinemaLook(id, { style, palette })
      expect(imageInput(store.read(), builtinModels, id).prompt).toBe(
        'new prompt\n\n配色：自定义（#123456）\n\n' + visual,
      )
      expect(store.read().nodes[0].data.prompt).toBe('new prompt')
    },
  )
  it('rejects video, unavailable references, disabled adapters and stale revisions', () => {
    const { store, id } = fixture()
    expect(() =>
      imageInput(
        store.read(),
        builtinModels.map((m) => ({ ...m, canGenerate: false })),
        id,
      ),
    ).toThrow('请选择可生成的图片模型')
    expect(() =>
      imageInput(
        store.read(),
        builtinModels.map((m) => ({ ...m, revision: 'new' })),
        id,
      ),
    ).toThrow('请重新选择模型并检查参数')
    store.commands.add('video', { x: 0, y: 0 })
    store.commands.connect(store.read().selectedId!, id)
    expect(() => imageInput(store.read(), builtinModels, id)).toThrow('引用节点')
  })
  it('does not overwrite edited inputs or recreate a deleted node when results arrive', () => {
    const { store, id } = fixture(),
      result = task(id)
    store.images.acceptTask(id, { ...result, status: 'processing', result: undefined })
    store.commands.edit(id, 'edited during generation')
    store.images.receiveTasks([result])
    expect(store.read().nodes[0].data.prompt).toBe('edited during generation')
    expect(store.read().nodes[0].data.result?.id).toBe(result.id)
    store.commands.undo()
    expect(store.read().nodes[0].data.result?.id).toBe(result.id)
    store.commands.removeNodes([id])
    store.images.receiveTasks([result])
    expect(store.read().nodes).toHaveLength(0)
    expect(store.images.read().tasks[result.id].status).toBe('succeeded')
  })
  it('keeps terminal results when an older polling response arrives', () => {
    const { store, id } = fixture(),
      result = task(id)
    store.images.acceptTask(id, result)
    store.images.receiveTasks([
      {
        ...result,
        status: 'processing',
        progress: 10,
        result: undefined,
        updatedAt: new Date(Date.parse(result.updatedAt) - 1000).toISOString(),
      },
    ])
    expect(store.images.read().tasks[result.id].status).toBe('succeeded')
  })
  it('ignores a late old result and duplicates images without inheriting active work', () => {
    const { store, id } = fixture(),
      old = task(id),
      current = task(id, '22222222-2222-4222-8222-222222222222')
    store.images.acceptTask(id, { ...old, status: 'processing', result: undefined })
    store.images.acceptTask(id, { ...current, status: 'processing', result: undefined })
    store.images.receiveTasks([old])
    expect(store.read().nodes[0].data.result).toBeUndefined()
    store.images.receiveTasks([current])
    store.commands.duplicate(id)
    const copy = store.read().nodes[1]
    expect(copy.data.result?.id).toBe(current.id)
    expect(store.images.read().nodeTasks[copy.id]).toBeUndefined()
    const parsed = parseClipboardNode(
      JSON.stringify({
        format: 'opengencanvas-node-v1',
        node: {
          ...copy,
          data: { ...copy.data, result: { ...copy.data.result, url: 'https://evil.example.com/' } },
        },
      }),
      builtinModels,
    )
    expect(parsed?.data.result?.url).toBe(`/api/v1/image-assets/${current.id}`)
  })
})
