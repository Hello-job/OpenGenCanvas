// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { EditorContext } from '@/pages/canvas/components/context'
import { useScriptNode } from '@/pages/canvas/hooks/use-script-node'
import { useScriptDraft } from '@/pages/canvas/hooks/use-script-draft'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import { restoreCanvas, serializeCanvas } from '@/pages/canvas/editor/persistence'
import type { ScriptNodeController } from '@/pages/canvas/hooks/use-script-node'

vi.mock('@/pages/canvas/hooks/use-script-draft', () => ({
  useScriptDraft: vi.fn<typeof useScriptDraft>(),
}))
afterEach(() => vi.resetAllMocks())

it('persists generator settings, preserves them across panel changes and rejects read-only writes', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const editor = createCanvasEditor()
  editor.commands.add('script', { x: 0, y: 0 })
  const node = editor.read().nodes[0]
  const textId = crypto.randomUUID()
  vi.mocked(useScriptDraft).mockReturnValue({
    busy: false,
    detail: {},
    catalog: { data: { models: [{ id: textId, revision: 'text-v2' }] } },
  } as unknown as ReturnType<typeof useScriptDraft>)
  let controller: ScriptNodeController | undefined
  function Probe() {
    const value = useScriptNode(node)
    useEffect(() => {
      controller = value
    }, [value])
    return null
  }
  const root = createRoot(document.createElement('div'))
  try {
    await act(async () =>
      root.render(
        <EditorContext value={editor}>
          <Probe />
        </EditorContext>,
      ),
    )
    const image = {
      modelId: crypto.randomUUID(),
      templateRevision: 'image-v1',
      parameters: { ratio: '9:16' },
      drafts: {},
    }
    const video = {
      modelId: crypto.randomUUID(),
      templateRevision: 'video-v3',
      parameters: { duration: 5 },
      drafts: {},
    }
    const revision = controller!.doc.revision
    await act(async () => {
      controller!.setImageSettings(image)
      controller!.setVideoSettings(video)
      controller!.setStyle('黑白')
      controller!.setTextModel(textId)
      controller!.setGenerator({ inputExpanded: true, inputHeight: 280 })
    })
    await act(async () => controller!.openPanel('image'))
    expect(controller!.style).toBe('黑白')
    expect(controller!.doc.revision).toBe(revision)
    const restored = restoreCanvas(serializeCanvas(editor.read())).nodes[0]
    expect(restored.data.scriptView?.generator).toEqual({
      image,
      video,
      style: '黑白',
      textModelId: textId,
      textModelRevision: 'text-v2',
      inputExpanded: true,
      inputHeight: 280,
    })
    await act(async () => editor.commands.setWritable(false))
    await act(async () => controller!.setStyle('不得覆盖'))
    expect(editor.read().nodes[0].data.scriptView?.generator?.style).toBe('黑白')
    expect(controller!.error).toContain('只读')
  } finally {
    await act(async () => root.unmount())
    editor.queryClient.clear()
  }
})

it('waits for admission to finish before automatically consuming a completed result once', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const editor = createCanvasEditor()
  editor.commands.add('script', { x: 0, y: 0 })
  const original = editor.read().nodes[0]
  const requestId = crypto.randomUUID()
  editor.commands.setScript(original.id, {
    ...original.data.script!,
    revision: 3,
    draft: {
      requestId,
      modelId: crypto.randomUUID(),
      modelRevision: 'v1',
      text: '脚本任务：full',
      protocolVersion: 2,
      baseRevision: 3,
    },
  })
  const script = editor.read().nodes[0].data.script!
  const preview = { requestId, script: { ...script, revision: 4, draft: undefined } }
  const loadPreview = vi.fn<() => Promise<typeof preview>>().mockResolvedValue(preview),
    apply = vi.fn<(result: typeof preview) => Promise<void>>().mockResolvedValue(undefined)
  let busy = true,
    status = 'succeeded'
  vi.mocked(useScriptDraft).mockImplementation(
    () =>
      ({
        busy,
        detail: { data: { run: { status } } },
        loadPreview,
        apply,
      }) as unknown as ReturnType<typeof useScriptDraft>,
  )
  const root = createRoot(document.createElement('div'))
  function Probe() {
    useScriptNode(original)
    return null
  }
  const render = () =>
    root.render(
      <EditorContext value={editor}>
        <Probe />
      </EditorContext>,
    )
  try {
    await act(async () => render())
    expect(loadPreview).not.toHaveBeenCalled()
    busy = false
    await act(async () => render())
    expect(loadPreview).toHaveBeenCalledTimes(1)
    expect(apply).toHaveBeenCalledWith(preview)
    status = 'running'
    await act(async () => render())
    status = 'succeeded'
    await act(async () => render())
    expect(loadPreview).toHaveBeenCalledTimes(1)
    const nextRequest = crypto.randomUUID()
    await act(async () =>
      editor.commands.setScript(original.id, {
        ...script,
        revision: 5,
        draft: { ...script.draft!, requestId: nextRequest, baseRevision: 4 },
      }),
    )
    expect(loadPreview).toHaveBeenCalledTimes(1)
    await act(async () => {
      editor.commands.setScript(original.id, {
        ...script,
        draft: { ...script.draft!, requestId: nextRequest },
      })
      editor.commands.setWritable(false)
    })
    expect(loadPreview).toHaveBeenCalledTimes(1)
  } finally {
    await act(async () => root.unmount())
    editor.queryClient.clear()
  }
})
