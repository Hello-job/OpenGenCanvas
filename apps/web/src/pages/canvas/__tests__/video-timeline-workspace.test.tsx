// @vitest-environment jsdom
import { act, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { ToastProvider } from '@opengencanvas/ui/components/ui/toast-provider'
import { uploadCanvasMedia } from '@/services/api/media-assets'
import { VideoEditorPanel } from '@/components/video-editor/components/workspace/video-editor-panel'
import { readDraft, writeDraft } from '@/pages/tools/video-editor/runtime/drafts'
import { exportEdit } from '@/pages/tools/video-editor/runtime/export-video'
import { createCanvasEditor } from '../editor/editor'
import { CanvasSaveController } from '../editor/save-controller'
import { EditorContext, PersistenceContext } from '../components/context'
import Timeline from '../components/nodes/production/timeline'

// Keep the canvas commands, tool lifecycle and controlled editor. Substitute the
// DOM-heavy preview and the storage, metadata, encoding and upload boundaries.
vi.mock('@/components/video-editor/components/workspace/video-editor-panel', () => ({
  VideoEditorPanel: vi.fn<typeof VideoEditorPanel>(
    ({ mediaStatus }: ComponentProps<typeof VideoEditorPanel>) => <div>{mediaStatus}</div>,
  ),
}))
vi.mock('@/components/video-editor/components/media/media-metadata', () => ({
  loadEditSource: async (source: { id: string }) => ({
    ...source,
    width: 640,
    height: 360,
    duration: 4,
  }),
}))
vi.mock('@/pages/tools/video-editor/runtime/drafts', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readDraft: vi.fn<typeof readDraft>(async () => undefined),
  writeDraft: vi.fn<typeof writeDraft>(async () => {}),
}))
vi.mock('@/pages/tools/video-editor/runtime/export-video', () => ({
  exportEdit: vi.fn<typeof exportEdit>(),
}))
vi.mock('@/services/api/media-assets', () => ({
  uploadCanvasMedia: vi.fn<typeof uploadCanvasMedia>(),
}))

let root: Root
let host: HTMLDivElement
const result = (id: string) => ({
  id,
  contentType: 'video/mp4' as const,
  width: 640,
  height: 360,
  byteSize: 1024,
  durationMs: 4000,
  createdAt: '',
  url: '/media/' + id,
})
const panel = () => vi.mocked(VideoEditorPanel).mock.lastCall![0]
beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  vi.mocked(uploadCanvasMedia).mockResolvedValue(result('output'))
  vi.mocked(exportEdit).mockResolvedValue({
    blob: new Blob(['render'], { type: 'video/mp4' }),
    width: 640,
    height: 360,
  })
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
async function mount(withOriginal: boolean, dedicated = false) {
  const editor = createCanvasEditor()
  editor.session.setState({ writable: true, scopeId: 'personal:user' })
  const source = editor.commands.add('video', { x: 0, y: 0 })!
  editor.commands.replaceMedia(source, result('input'))
  const nodeId = withOriginal
    ? source
    : editor.commands.add(
        'video',
        { x: 640, y: 0 },
        source,
        undefined,
        undefined,
        false,
        dedicated ? 'timeline' : undefined,
      )!
  const controller = new CanvasSaveController(editor, 'user', 'canvas', () => {})
  const flush = vi.spyOn(controller, 'flush').mockResolvedValue(undefined)
  vi.spyOn(controller, 'beforeOperation').mockResolvedValue({
    canvasId: 'canvas',
    sessionId: 'session',
    canvasRevision: 1,
    leaseGeneration: 1,
  })
  const close = vi.fn<() => void>()
  await act(async () =>
    root.render(
      <ToastProvider>
        <EditorContext.Provider value={editor}>
          <PersistenceContext.Provider
            value={{
              userId: 'user',
              controller,
              status: { mode: 'saved', localSaved: false, hasRecovery: false, message: '' },
            }}
          >
            <Timeline nodeId={nodeId} onClose={close} />
          </PersistenceContext.Provider>
        </EditorContext.Provider>
      </ToastProvider>,
    ),
  )
  return { editor, source, nodeId, flush, close }
}
it.each([true, false])(
  'writes an MP4 to a new result or an empty target and preserves the input (original %s)',
  async (withOriginal) => {
    const { editor, source, nodeId, flush, close } = await mount(withOriginal)
    expect(readDraft).toHaveBeenCalledWith(JSON.stringify(['canvas', 'user', 'canvas', nodeId]))
    expect(panel().session.doc.clips).toMatchObject([{ source: { id: 'input' }, in: 0, out: 4 }])
    expect(writeDraft).toHaveBeenCalled()
    expect(uploadCanvasMedia).not.toHaveBeenCalled()
    await act(async () => {
      await panel().session.exportVideo('canvas')
    })
    expect(uploadCanvasMedia).toHaveBeenCalledTimes(1)
    expect(uploadCanvasMedia).toHaveBeenCalledWith(
      expect.objectContaining({ canvasId: 'canvas', kind: 'video' }),
      expect.objectContaining({ type: 'video/mp4' }),
      expect.any(AbortSignal),
    )
    const { nodes, edges } = editor.read()
    const out = nodes.find((n) => n.data.result?.id === 'output')!
    expect(nodes).toHaveLength(2)
    expect(nodes.find((n) => n.id === source)?.data.result?.id).toBe('input')
    expect(nodes.find((n) => n.id === nodeId)?.data.authoring?.timeline).toEqual([
      { assetId: 'input', start: 0, end: 4, mute: false },
    ])
    expect(edges).toMatchObject([{ source, target: out.id }])
    expect(out.id === nodeId).toBe(!withOriginal)
    expect(flush).toHaveBeenCalledOnce()
    expect(close).toHaveBeenCalledOnce()
  },
)
it('stops writes after the active canvas loses edit access', async () => {
  const { editor, flush, close } = await mount(true)
  await act(async () => {
    editor.session.setState({ writable: false })
  })
  await act(async () => {
    await panel().session.exportVideo('canvas')
  })
  expect(exportEdit).not.toHaveBeenCalled()
  expect(uploadCanvasMedia).not.toHaveBeenCalled()
  expect(flush).not.toHaveBeenCalled()
  expect(close).not.toHaveBeenCalled()
})

it('preserves the editor and all its inputs when a new output is sent to the canvas', async () => {
  const { editor, nodeId, source, close } = await mount(false, true)
  expect(panel().session.doc.clips).toMatchObject([{ source: { id: 'input' } }])
  const other = crypto.randomUUID()
  await act(async () => {
    editor.commands.insertNode({
      id: other,
      type: 'video',
      name: '追加',
      schemaVersion: 1,
      position: { x: 0, y: 420 },
      data: { text: '', prompt: '', result: result('extra') },
    })
    editor.commands.select(nodeId)
  })
  expect(panel().session.doc.clips).toHaveLength(1)
  await act(async () => editor.commands.connect(other, nodeId))
  expect(panel().session.doc.clips).toMatchObject([
    { source: { id: 'input' } },
    { source: { id: 'extra' } },
  ])
  await act(async () => {
    await panel().session.exportVideo('canvas')
  })
  const { nodes, edges } = editor.read()
  const output = nodes.find((n) => n.data.result?.id === 'output')!
  expect(output.position.x).toBeGreaterThan(640)
  expect(nodes.find((n) => n.id === nodeId)?.data.result).toBeUndefined()
  expect(nodes.find((n) => n.id === nodeId)?.data.authoring?.timeline).toHaveLength(2)
  expect(edges).toMatchObject([
    { source, target: nodeId },
    { source: other, target: nodeId },
    { source: nodeId, target: output.id, derived: true },
  ])
  expect(close).toHaveBeenCalledOnce()
})
it('stores simple trims on the editor when dismissed, without uploading a rendered file', async () => {
  const { editor, nodeId, close } = await mount(false, true)
  const clip = panel().session.doc.clips[0]
  if (clip.kind !== 'video') throw new Error('missing clip')
  await act(async () => panel().session.updateClip({ ...clip, in: 0.5, out: 3 }))
  await act(async () => panel().onClose?.())
  expect(editor.read().nodes.find((n) => n.id === nodeId)?.data.authoring?.timeline).toEqual([
    { assetId: 'input', start: 0.5, end: 3, mute: false },
  ])
  expect(uploadCanvasMedia).not.toHaveBeenCalled()
  expect(close).toHaveBeenCalledOnce()
})

it('finishes an export on the canvas after closing the editor and retries a failed save only once', async () => {
  const { editor, nodeId, flush, close } = await mount(false, true)
  const task = () => editor.timelineExports.store.getState().tasks.get(nodeId)
  flush.mockRejectedValueOnce(new Error('network'))
  let pending!: Promise<unknown>
  await act(async () => {
    pending = panel().session.exportVideo('canvas')
    expect(task()?.status).toBe('running')
    expect(close).toHaveBeenCalledOnce()
    root.render(null)
  })
  await pending
  const failed = task()
  expect(failed?.status).toBe('failed')
  if (failed?.status !== 'failed') throw new Error('missing retry')
  failed.retry()
  await vi.waitFor(() => expect(task()?.status).toBe('completed'))
  expect(flush).toHaveBeenCalledTimes(2)
  expect(uploadCanvasMedia).toHaveBeenCalledOnce()
  expect(editor.read().nodes.filter((n) => n.data.result?.id === 'output')).toHaveLength(1)
})

it.each(['cancel', 'delete', 'readOnly'] as const)(
  'stops background rendering on %s',
  async (reason) => {
    const { editor, nodeId } = await mount(false, true)
    const jobs = editor.timelineExports
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let signal!: AbortSignal
    const task = jobs.start(nodeId, editor.read().hydration, async (current, progress) => {
      signal = current
      progress(42)
      await gate
      progress(96)
    })
    expect(jobs.store.getState().tasks.get(nodeId)?.progress).toBe(42)
    await act(async () => {
      if (reason === 'cancel') jobs.cancel(nodeId)
      if (reason === 'delete')
        editor.document.setState(({ nodes }) => ({ nodes: nodes.filter((n) => n.id !== nodeId) }))
      if (reason === 'readOnly') editor.session.setState({ writable: false })
    })
    expect(signal.aborted).toBe(true)
    release()
    await task
    expect(jobs.store.getState().tasks.size).toBe(0)
  },
)
