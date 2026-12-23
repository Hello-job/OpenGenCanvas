import { describe, expect, it, vi } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import {
  createMediaEditOperation,
  type MediaEditResult,
} from '@/pages/canvas/editor/media/edit-operation'
import { audioPolicy } from '@/pages/canvas/editor/nodes/audio'
import type { AudioAsset } from '@/pages/canvas/editor/audio/assets'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { MediaUploadInput } from '@/types/media'

function fixture() {
  const editor = createCanvasEditor(),
    sourceId = crypto.randomUUID()
  const asset: AudioAsset = {
    id: crypto.randomUUID(),
    contentType: 'audio/mpeg',
    byteSize: 100,
    width: 0,
    height: 0,
    createdAt: new Date().toISOString(),
    url: '/api/v1/audio-assets/source',
  }
  editor.commands.insertNode({
    id: sourceId,
    type: 'audio',
    schemaVersion: 1,
    name: '原音频',
    position: { x: 10, y: 20 },
    data: { text: '', prompt: '', result: asset },
  })
  editor.document.setState({ past: [] })
  const persistence = {
    beforeOperation: vi.fn<CanvasSaveController['beforeOperation']>(async () => ({
      canvasId: crypto.randomUUID(),
      sessionId: crypto.randomUUID(),
      canvasRevision: 1,
      leaseGeneration: 1,
    })),
    flush: vi.fn<CanvasSaveController['flush']>(async () => {}),
    rejectExternalWrite: vi.fn<CanvasSaveController['rejectExternalWrite']>(async () => {}),
  }
  const result: AudioAsset = { ...asset, id: crypto.randomUUID(), contentType: 'audio/wav' }
  const upload = vi.fn<(input: MediaUploadInput, blob: Blob) => Promise<AudioAsset>>(
    async () => result,
  )
  const operation = createMediaEditOperation(
    editor,
    persistence,
    { nodeId: sourceId, assetId: asset.id, hydration: editor.read().hydration, kind: 'audio' },
    'trim-audio',
    upload,
  )
  const encode = vi.fn<() => Promise<MediaEditResult[]>>(async () => [
    { kind: 'audio', blob: new Blob(['wav'], { type: 'audio/wav' }), label: '裁剪' },
  ])
  return { editor, sourceId, asset, persistence, result, upload, operation, encode }
}

describe('one audio node edit lifecycle', () => {
  it('preserves the source, saves a WAV ID and provenance, restores and undoes the result atomically', async () => {
    const f = fixture(),
      original = f.editor.read().nodes[0]
    const ids = await f.operation.run(f.encode)
    expect(f.editor.read().nodes[0]).toBe(original)
    expect(f.editor.read().nodes.map((n) => n.type)).toEqual(['audio', 'audio'])
    expect(f.upload.mock.calls[0][0]).toMatchObject({
      purpose: 'trim-audio',
      kind: 'audio',
      nodeId: f.sourceId,
      sourceAssetId: f.asset.id,
    })
    const saved = f.editor.snapshot()
    expect(saved.nodes[1].data.assetId).toBe(f.result.id)
    expect(saved.nodes[1].data).not.toHaveProperty('url')
    expect(saved.edges[0]).toMatchObject({ sourcePort: 'audio', targetPort: 'source-media' })
    const copy = createCanvasEditor()
    copy.commands.load(saved)
    expect(copy.read().nodes[1].data.result).toEqual(f.result)
    expect(copy.read().edges[0].derived).toBe(true)
    expect(f.editor.read().past).toHaveLength(1)
    f.editor.commands.undo()
    expect(f.editor.read().nodes).toEqual([original])
    f.editor.commands.redo()
    expect(f.editor.read().nodes[1].id).toBe(ids![0])
    const clipboard = audioPolicy.clipboard(
      { result: { ...f.result, url: 'https://untrusted.test' } },
      [],
    )
    expect(clipboard?.result?.url).toBe(`/api/v1/audio-assets/${f.result.id}`)
    expect(clipboard?.result?.contentType).toBe('audio/wav')
  })
  it('freezes the upload bytes and request after an unknown response, then retries only canvas saving', async () => {
    const f = fixture()
    f.upload.mockRejectedValueOnce(new TypeError('lost response'))
    await expect(f.operation.run(f.encode)).rejects.toThrow('lost response')
    f.persistence.flush.mockRejectedValueOnce(new Error('offline'))
    await expect(f.operation.run(f.encode)).rejects.toThrow('offline')
    expect(f.upload.mock.calls[1]).toEqual(f.upload.mock.calls[0])
    await f.operation.run(f.encode)
    expect(f.encode).toHaveBeenCalledTimes(1)
    expect(f.upload).toHaveBeenCalledTimes(2)
    expect(f.persistence.beforeOperation).toHaveBeenCalledTimes(1)
    f.editor.commands.undo()
    await expect(f.operation.run(f.encode)).rejects.toThrow('撤销')
    expect(f.editor.read().nodes).toHaveLength(1)
  })
  it.each(['deleted', 'readonly', 'reload'] as const)(
    'rejects a late upload after %s',
    async (change) => {
      const f = fixture()
      let release!: (asset: AudioAsset) => void
      f.upload.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            release = resolve
          }),
      )
      const pending = f.operation.run(f.encode)
      await vi.waitFor(() => expect(f.upload).toHaveBeenCalled())
      if (change === 'deleted') f.editor.commands.removeNodes([f.sourceId])
      else if (change === 'readonly') f.editor.session.setState({ writable: false })
      else f.editor.commands.load(f.editor.snapshot())
      release(f.result)
      await expect(pending).rejects.toThrow(/改变|删除/)
      expect(f.editor.read().nodes).toHaveLength(change === 'deleted' ? 0 : 1)
    },
  )
})
