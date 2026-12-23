import { describe, expect, it, vi } from 'vitest'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { MediaEditResult } from '@/pages/canvas/editor/media/edit-operation'
import { createMediaEditOperation } from '@/pages/canvas/editor/media/edit-operation'
import type { MediaAsset, MediaUploadInput } from '@/types/media'

function fixture() {
  const editor = createCanvasEditor()
  const sourceId = crypto.randomUUID(),
    assetId = crypto.randomUUID()
  editor.commands.insertNode({
    id: sourceId,
    type: 'video',
    schemaVersion: 1,
    name: '原视频',
    position: { x: 10, y: 20 },
    data: {
      text: '',
      prompt: '',
      result: {
        id: assetId,
        contentType: 'video/mp4',
        width: 320,
        height: 180,
        byteSize: 100,
        createdAt: '',
        url: '/video.mp4',
      },
    },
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
    rejectExternalWrite: vi.fn<CanvasSaveController['rejectExternalWrite']>(
      async (_error: unknown) => {},
    ),
  }
  const upload = vi.fn<(input: MediaUploadInput, bytes: Blob) => Promise<MediaAsset>>(
    async (input: MediaUploadInput, _bytes: Blob): Promise<MediaAsset> =>
      input.kind === 'audio'
        ? {
            id: crypto.randomUUID(),
            contentType: 'audio/mpeg',
            width: 0,
            height: 0,
            byteSize: 10,
            createdAt: '',
            url: '/audio.mp3',
          }
        : {
            id: crypto.randomUUID(),
            contentType: 'video/mp4',
            width: 320,
            height: 180,
            byteSize: 100,
            createdAt: '',
            url: '/silent.mp4',
          },
  )
  const operation = createMediaEditOperation(
    editor,
    persistence,
    { nodeId: sourceId, assetId, hydration: editor.read().hydration, kind: 'video' },
    'separate',
    upload,
  )
  const encode = vi.fn<() => Promise<MediaEditResult[]>>(async () => [
    { kind: 'video' as const, blob: new Blob(['video']), label: '静音视频' },
    { kind: 'audio' as const, blob: new Blob(['audio']), label: '音轨' },
  ])
  return { editor, persistence, upload, operation, encode, sourceId }
}

describe('video edit result lifecycle', () => {
  it('persists both outputs and provenance in one undo step, and restores audio', async () => {
    const f = fixture(),
      original = f.editor.read().nodes[0]
    const ids = await f.operation.run(f.encode)
    expect(f.editor.read().nodes[0]).toBe(original)
    expect(f.editor.read().nodes.map((n) => n.type)).toEqual(['video', 'video', 'audio'])
    expect(f.editor.snapshot().edges.map((e) => e.targetPort)).toEqual([
      'source-media',
      'source-media',
    ])
    expect(f.editor.snapshot().nodes[2].data.assetId).toBe(f.editor.read().nodes[2].data.result?.id)
    expect(f.editor.read().past).toHaveLength(1)
    const copy = createCanvasEditor()
    copy.commands.load(f.editor.snapshot())
    expect(copy.read().nodes[2].data.result?.contentType).toBe('audio/mpeg')
    expect(copy.read().edges.every((e) => e.derived)).toBe(true)
    f.editor.commands.undo()
    expect(f.editor.read().nodes).toEqual([original])
    f.editor.commands.redo()
    expect(
      f.editor
        .read()
        .nodes.slice(1)
        .map((n) => n.id),
    ).toEqual(ids)
  })
  it('keeps the first uploaded output and retries the second using identical frozen bytes and request IDs', async () => {
    const f = fixture()
    f.upload
      .mockImplementationOnce(async () => ({
        id: crypto.randomUUID(),
        contentType: 'video/mp4',
        width: 320,
        height: 180,
        byteSize: 100,
        createdAt: '',
        url: '/silent.mp4',
      }))
      .mockRejectedValueOnce(new TypeError('lost response'))
    await expect(f.operation.run(f.encode)).rejects.toThrow('lost response')
    expect(f.editor.read().nodes).toHaveLength(1)
    await f.operation.run(f.encode)
    expect(f.encode).toHaveBeenCalledTimes(1)
    expect(f.upload.mock.calls[2]).toEqual(f.upload.mock.calls[1])
    expect(f.persistence.beforeOperation).toHaveBeenCalledTimes(1)
  })
  it('retries only saving after insertion, and never restores an undone result', async () => {
    const f = fixture()
    f.persistence.flush.mockRejectedValueOnce(new Error('offline'))
    await expect(f.operation.run(f.encode)).rejects.toThrow('offline')
    await f.operation.run(f.encode)
    expect(f.upload).toHaveBeenCalledTimes(2)
    expect(f.encode).toHaveBeenCalledTimes(1)
    f.editor.commands.undo()
    await expect(f.operation.run(f.encode)).rejects.toThrow('撤销')
  })
  it('does not insert late results after the source was removed', async () => {
    const f = fixture()
    let release!: (a: MediaAsset) => void
    f.upload.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve
        }),
    )
    const run = f.operation.run(f.encode)
    await vi.waitFor(() => expect(f.upload).toHaveBeenCalled())
    f.editor.commands.removeNodes([f.sourceId])
    release({
      id: crypto.randomUUID(),
      contentType: 'video/mp4',
      width: 320,
      height: 180,
      byteSize: 100,
      createdAt: '',
      url: '/silent.mp4',
    })
    await expect(run).rejects.toThrow('删除')
    expect(f.editor.read().nodes).toHaveLength(0)
  })
})
