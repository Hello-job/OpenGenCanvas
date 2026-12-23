import { describe, expect, it } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import {
  canvasDiff,
  copyCanvasSnapshot,
  restoreCanvas,
  serializeCanvas,
} from '@/pages/canvas/editor/persistence'

const access = { sessionId: 'page', generation: 1 }
describe('canvas persistence boundaries', () => {
  it('normalizes empty prompt parts to the server omitted form without a save loop', () => {
    const editor = createCanvasEditor()
    editor.commands.add('image', { x: 0, y: 0 })
    editor.document.setState({
      nodes: editor.read().nodes.map((n) => ({ ...n, data: { ...n.data, promptParts: [] } })),
    })
    const local = editor.snapshot()
    expect(local.nodes[0].data.promptParts).toBeUndefined()
    const server = structuredClone(local)
    delete server.nodes[0].data.promptParts
    expect(canvasDiff(server, local, access, 2)).toBeNull()
  })
  it('compares JSON values independently of PostgreSQL JSONB key order', () => {
    const store = createCanvasEditor()
    store.commands.add('image', { x: 10, y: 20 })
    const before = serializeCanvas(store.read()),
      after = structuredClone(before)
    before.nodes[0].data = { text: '', prompt: '' }
    after.nodes[0].data = { prompt: '', text: '' }
    expect(canvasDiff(before, after, access, 4)).toBeNull()
    after.nodes[0].position = { x: 50, y: 20 }
    expect(canvasDiff(before, after, access, 4)?.nodes.update).toEqual([
      { id: after.nodes[0].id, changes: { position: { x: 50, y: 20 } } },
    ])
  })
  it('keeps media metadata in recovery drafts but sends only the asset reference', () => {
    const store = createCanvasEditor()
    const empty = serializeCanvas(store.read())
    store.commands.add('image', { x: 0, y: 0 })
    const asset = {
      id: crypto.randomUUID(),
      url: '/api/v1/image-assets/owned',
      contentType: 'image/png' as const,
      width: 640,
      height: 360,
      byteSize: 100,
      createdAt: '2026-10-22T00:00:00Z',
    }
    store.document.setState({
      nodes: store.read().nodes.map((n) => ({ ...n, data: { ...n.data, result: asset } })),
    })
    const draft = serializeCanvas(store.read())
    expect(restoreCanvas(draft).nodes[0].data.result).toEqual(asset)
    const payload = JSON.parse(JSON.stringify(canvasDiff(empty, draft, access, 0)))
    expect(payload.nodes.create[0].data.assetId).toBe(asset.id)
    expect(JSON.stringify(payload)).not.toContain(asset.url)
    expect(payload.nodes.create[0].result).toBeUndefined()
  })
  it('uses each source policy for ports and rejects missing sources instead of assuming image', () => {
    const editor = createCanvasEditor()
    for (const type of ['text', 'image', 'video'] as const)
      editor.commands.add(type, { x: 0, y: 0 })
    const [text, image, video] = editor.read().nodes
    editor.commands.connect(text.id, video.id)
    editor.commands.connect(image.id, video.id)
    expect(editor.snapshot().edges.map((e) => [e.sourcePort, e.targetPort])).toEqual([
      ['text', 'prompt'],
      ['image', 'reference-image'],
    ])
    editor.document.setState({
      edges: [{ id: 'bad', source: 'missing', target: video.id, order: 0 }],
    })
    expect(() => editor.snapshot()).toThrow('连线来源节点不存在')
  })
  it('copies node and edge identities while dropping active task associations', () => {
    const store = createCanvasEditor()
    store.commands.add('text', { x: 0, y: 0 })
    store.commands.add('image', { x: 400, y: 0 }, store.read().nodes[0].id)
    const original = serializeCanvas(store.read())
    original.nodes[1].taskId = crypto.randomUUID()
    const copy = copyCanvasSnapshot(original)
    expect(copy.nodes[0].id).not.toBe(original.nodes[0].id)
    expect(copy.nodes[1].taskId).toBeUndefined()
    expect(copy.edges[0]).toMatchObject({ source: copy.nodes[0].id, target: copy.nodes[1].id })
    expect(copy.edges[0].id).not.toBe(original.edges[0].id)
  })
})
