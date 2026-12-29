import { it, expect, describe, vi } from 'vitest'
import { uploadCanvasMedia } from '@/services/api/media-assets'
import { builtinModels } from '@tests/fixtures/models'
import { createCanvasEditor } from '../editor/editor'
import { parseClipboardNode } from '../editor/clipboard'
import { canConnect, canAddConnected, type CanvasNode } from '../editor/document'
import { executionOrder } from '../editor/groups/execution'
import { recognizeReferences } from '../editor/prompt-inference'
import { prepareCanvasText, translationSource } from '../editor/text-assistant'
import { connectNodes } from '../editor/commands'
import { restoreCanvas, serializeCanvas } from '../editor/persistence'
import { createMediaUploadOperation } from '../editor/media/upload-operation'

const pos = { x: 0, y: 0 }
const make = (id: string, type: CanvasNode['type']): CanvasNode => ({
  id,
  type,
  name: id,
  position: pos,
  schemaVersion: 1,
  data: { text: '', prompt: 'prompt' },
})
const picture = {
  id: 'pic',
  width: 32,
  height: 32,
  byteSize: 12,
  createdAt: '',
  contentType: 'image/png' as const,
  url: '/pic',
}
describe('canvas authoring', () => {
  it('quotes the same text and unique image numbers that chat receives', () => {
    const model = { id: 'chat', revision: 'r1', name: 'chat', supportsImages: true, maxImages: 3 }
    const nodes = [
      make('source', 'text'),
      make('a', 'image'),
      make('b', 'image'),
      make('clip', 'video'),
      make('result', 'text'),
    ]
    nodes[0].data.text = '蓝色小船'
    nodes[1].data.result = picture
    nodes[2].data.result = picture
    nodes[3].data.result = { ...picture, id: 'movie', contentType: 'video/mp4', durationMs: 1000 }
    const edges = nodes
      .slice(0, 4)
      .map((node, order) => ({ id: 'e' + order, source: node.id, target: 'result', order }))
    const doc = { nodes, edges }
    const draft = prepareCanvasText(doc, 'result', '  总结 ', model)
    expect(draft.count).toBe(3)
    expect(draft.prompt).toContain('蓝色小船')
    expect(draft.text).toBe(draft.prompt + '[image 1][image 1][image 2][image 3]')
    expect(prepareCanvasText(doc, undefined, '翻译文本', model).count).toBe(0)
    expect(() => prepareCanvasText(doc, 'result', '总结', { ...model, maxImages: 2 })).toThrow(
      '3 张',
    )
    expect(() => prepareCanvasText(doc, undefined, '中'.repeat(12000), model)).toThrow('过长')
    nodes[3].data.result = undefined
    expect(() => prepareCanvasText(doc, 'result', '总结', model)).toThrow('生成引用')
  })
  it('resumes only the unacknowledged part and refreshes the canvas revision before publishing', async () => {
    const size = 4 * 1024 * 1024
    const body = new Blob([new Uint8Array(size + 7)], { type: 'video/mp4' })
    const input = {
      requestId: crypto.randomUUID(),
      canvasId: crypto.randomUUID(),
      sessionId: crypto.randomUUID(),
      canvasRevision: 3,
      leaseGeneration: 1,
      kind: 'video' as const,
      purpose: 'upload' as const,
    }
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ nextOffset: size }, { status: 202 }))
      .mockRejectedValueOnce(new DOMException('paused', 'AbortError'))
      .mockResolvedValueOnce(Response.json({ id: 'ok' }, { status: 201 }))
    vi.stubGlobal('fetch', fetcher)
    try {
      const progress = vi.fn<(percent: number) => void>(),
        refresh = vi.fn<() => Promise<typeof input>>(async () => ({ ...input, canvasRevision: 4 }))
      await expect(
        uploadCanvasMedia(input, body, undefined, { progress, refresh }),
      ).rejects.toThrow('paused')
      await expect(
        uploadCanvasMedia(input, body, undefined, { progress, refresh }),
      ).resolves.toEqual({ id: 'ok' })
      expect(fetcher.mock.calls.map(([, init]) => (init!.body as FormData).get('offset'))).toEqual([
        '0',
        String(size),
        String(size),
      ])
      expect(refresh).toHaveBeenCalledTimes(1)
      expect(input.canvasRevision).toBe(4)
      expect(progress.mock.calls.map((a) => a[0])).toEqual([99, 100])
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it('retains safe node settings without restoring tasks or out-of-range candidates', () => {
    const parse = (type: string, authoring: Record<string, unknown>) =>
      parseClipboardNode(
        JSON.stringify({
          format: 'opengencanvas-node-v1',
          node: { type, name: 'copy', data: { text: '', prompt: '', authoring } },
        }),
      )?.data.authoring
    expect(
      parse('text', { instruction: '改写', textModelId: 'demo', mutedTaskId: 'legacy' }),
    ).toEqual({ instruction: '改写', textModelId: 'demo' })
    expect(parse('video', { videoCount: 3, videoMode: 'frames', mutedTaskId: 'legacy' })).toEqual({
      videoCount: 3,
      videoMode: 'frames',
    })
    expect(parse('video', { videoCount: 8 })).toEqual({ videoCount: 4 })
    expect(parse('video', { videoCount: 30, videoMode: 'invalid' })).toBeUndefined()
    expect(parse('text', { videoEffectId: 'ink' })).toEqual({ videoEffectId: 'ink' })
  })
  it('never leaves an orphan after an invalid add', () => {
    const editor = createCanvasEditor(builtinModels)
    editor.commands.add('image', pos)
    const id = editor.read().nodes[0].id
    expect(canAddConnected(editor.read(), 'audio', id)).toBe(false)
    expect(() => editor.commands.add('audio', pos, id)).toThrow('无法作为输入')
    expect(editor.read().nodes).toHaveLength(1)
    expect(canAddConnected(editor.read(), 'text', id, undefined, true)).toBe(true)
    editor.commands.add('text', pos, id, undefined, 'top-left', true)
    const saved = serializeCanvas(editor.read())
    expect(restoreCanvas(saved).nodes[1].data.authoring?.instruction).toBe('')
  })
  it('expands grid references in slot order and blocks cycles', () => {
    const a = make('a', 'image'),
      b = make('b', 'image'),
      g = make('g', 'storyboard'),
      v = make('v', 'video')
    g.data.storyboard = { slots: ['b', null, 'a'] } as typeof g.data.storyboard
    const doc = connectNodes({ nodes: [a, b, g, v], edges: [] }, g.id, v.id)
    expect(doc.edges.map((e) => e.source)).toEqual(['b', 'a'])
    expect(canConnect(doc, v.id, a.id)).toBe(false)
  })
  it('preserves unique mentions and rejects missing translation tokens', () => {
    const node = make('winter', 'image')
    node.data.result = picture
    const parts = recognizeReferences(
      [{ type: 'text', text: 'winter.png 和 图1' }],
      [{ node, label: '图片 1', placeholder: '[image 1]' }],
    )!
    expect(parts.filter((p) => p.type === 'reference')).toHaveLength(2)
    const source = translationSource(parts)
    expect(source.decode(source.text)).toEqual(parts)
    expect(() => source.decode('no refs')).toThrow('缺失素材引用')
  })
  it('runs upstream nodes first and skips completed members', () => {
    const a = make('a', 'image'),
      b = make('b', 'image'),
      group = make('g', 'group')
    group.data.group = { members: ['b', 'a'] } as typeof group.data.group
    a.data.generation = b.data.generation = {
      modelId: 'm',
      parameters: {},
      templateRevision: '1',
      drafts: {},
    }
    const doc = connectNodes({ nodes: [a, b, group], edges: [] }, a.id, b.id)
    expect(executionOrder(doc, group.id, false)).toEqual(['a', 'b'])
    a.data.result = picture
    expect(executionOrder(doc, group.id, true)).toEqual(['b'])
  })
  it('imports subtitles without uploading and clears results with undo', async () => {
    const editor = createCanvasEditor(builtinModels)
    const text = 'WEBVTT\n\n测试'
    const file = {
      name: 'a.vtt',
      size: 15,
      arrayBuffer: async () => new TextEncoder().encode(text).buffer,
    } as File
    const op = createMediaUploadOperation(
      editor,
      {
        flush: async () => {},
        beforeOperation: async () => {
          throw Error()
        },
        rejectExternalWrite: async () => {},
      },
      file,
      pos,
      async () => {
        throw Error()
      },
    )
    await op.run()
    expect(editor.read().nodes[0].data.text).toBe(text)
    const node = make('a', 'image')
    node.data.result = picture
    editor.commands.insertNode(node)
    editor.commands.replaceMedia(node.id, undefined, picture.id)
    expect(editor.read().nodes[1].data.result).toBeUndefined()
    editor.commands.undo()
    expect(editor.read().nodes[1].data.result?.id).toBe('pic')
  })
})
