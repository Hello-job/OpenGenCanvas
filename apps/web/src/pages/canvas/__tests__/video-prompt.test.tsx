// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { ReactFlow } from '@xyflow/react'
import { useStore } from 'zustand'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { EditorContext } from '../components/context'
import { MediaGenerateButton } from '../components/media-generate-button'
import { ImageGenerationContext } from '../components/nodes/image/execution-context'
import { PromptEditorFrame } from '../components/prompt-editor-frame'
import { CanvasNodeView } from '../components/canvas-node'
import type { FlowNode } from '../editor/flow-projection'
import {
  VideoOptions,
  VideoCountControl,
  VideoModeStatus,
} from '../components/nodes/video/video-options'
import type { CanvasNode } from '../editor/document'
import { referenceIssue } from '../editor/prompt'
import { createCanvasEditor } from '../editor/editor'
import {
  automaticVideoLabel,
  suggestedVideoMode,
  videoInputs,
  videoModeIssues,
  videoParameterFields,
} from '../editor/video/reference-mode'

const seed: ModelTemplate = {
  id: 'seedance',
  kind: 'video',
  name: 'Seedance 2.5',
  canGenerate: true,
  revision: 'v1',
  supportsSeedanceDraft: true,
  supportsAudioReference: true,
  maxImages: 4,
  maxVideos: 1,
  fields: [
    {
      key: 'ratio',
      label: '比例',
      kind: 'choices',
      default: '16:9',
      options: ['16:9', 'adaptive'].map((value) => ({ value, label: value })),
    },
    {
      key: 'resolution',
      label: '清晰度',
      kind: 'choices',
      default: '720p',
      options: ['480p', '720p', '1080p', '4k'].map((value) => ({ value, label: value })),
    },
    {
      key: 'duration',
      label: '时长',
      kind: 'range',
      default: 5,
      min: 4,
      max: 30,
      step: 1,
      unit: '秒',
    },
    {
      key: 'audio',
      label: '声音',
      kind: 'choices',
      default: true,
      options: [
        { value: true, label: '开启' },
        { value: false, label: '关闭' },
      ],
    },
  ],
}
const standard = { ...seed, id: 'standard', name: '普通视频', supportsSeedanceDraft: false }
function media(id: string, durationMs?: number): CanvasNode {
  return {
    id,
    type: durationMs === undefined ? 'image' : 'video',
    name: id,
    schemaVersion: 1,
    position: { x: 0, y: 0 },
    data: {
      text: '',
      prompt: '',
      result: {
        id,
        url: '/assets/' + id,
        width: 640,
        height: 360,
        byteSize: 500,
        createdAt: '2026-12-01T10:00:00Z',
        ...(durationMs === undefined
          ? { contentType: 'image/png' as const }
          : { contentType: 'video/mp4' as const, durationMs }),
      },
    },
  }
}
it('names auto mode from the current input kinds without forcing an edit', () => {
  expect(automaticVideoLabel([], seed)).toBe('文生视频')
  expect(automaticVideoLabel([media('one')], seed)).toBe('全能参考')
  expect(automaticVideoLabel([media('one')], standard)).toBe('图生视频')
  expect(automaticVideoLabel([media('clip', 6000)], standard)).toBe('视频参考')
  expect(automaticVideoLabel([media('one'), media('clip', 6000)], seed)).toBe('全能参考')
})

let root: Root, host: HTMLDivElement
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
async function mount(inputs: CanvasNode[] = [], models = [seed, standard]) {
  const editor = createCanvasEditor(models)
  const id = editor.commands.add('video', { x: 400, y: 0 })!
  editor.document.setState((state) => ({
    nodes: [...state.nodes, ...inputs],
    edges: inputs.map((source, order) => ({
      id: 'edge' + order,
      source: source.id,
      target: id,
      order,
    })),
  }))
  const current = () => editor.read().nodes.find((n) => n.id === id)!
  function Panel() {
    const doc = useStore(editor.document)
    const node = doc.nodes.find((n) => n.id === id)!
    return (
      <EditorContext.Provider value={editor}>
        <VideoOptions node={node} inputs={videoInputs(doc, id)} />
        <VideoModeStatus node={node} inputs={videoInputs(doc, id)} />
        <VideoCountControl node={node} />
      </EditorContext.Provider>
    )
  }
  await act(async () => root.render(<Panel />))
  return { editor, id, current }
}
function button(label: string) {
  const el = [...host.querySelectorAll('button')].find((item) => item.textContent === label)
  if (!el) throw Error('Missing button ' + label)
  return el
}
const click = async (label: string) => act(async () => button(label).click())
const countSlider = () =>
  host.querySelector<HTMLElement>('[role="slider"][aria-label="视频候选数量"]')!
const adjustCount = async (key: string) =>
  act(async () => {
    countSlider().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  })

it('keeps unavailable modes focusable and explains missing inputs without changing the document', async () => {
  const { editor, current } = await mount()
  const original = current()
  expect(host.querySelector('select')).toBeNull()
  expect(button('自动参考').getAttribute('aria-pressed')).toBe('true')
  await click('自动参考')
  for (const mode of ['首尾帧', '全能参考', '视频编辑', '样片转成片']) {
    expect(button(mode).getAttribute('aria-disabled')).toBe('true')
    expect(button(mode).getAttribute('aria-description')).toBeTruthy()
    await click(mode)
  }
  expect(current()).toBe(original)
  await click('480p 样片')
  expect(current().data.generation?.parameters.resolution).toBe('480p')
  await act(async () => editor.commands.undo())
  expect(current().data.generation?.parameters.resolution).toBe('720p')
  expect(button('自动参考').getAttribute('aria-pressed')).toBe('true')
})
it('selects first and last frames in edge order and rechecks availability on disconnect', async () => {
  const { editor, id, current } = await mount([media('a'), media('b')])
  await click('首尾帧')
  expect(current().data.authoring?.videoMode).toBe('frames')
  expect(current().data.generation?.parameters.ratio).toBe('adaptive')
  await act(async () => editor.commands.reorderReferences(id, ['b', 'a']))
  expect(videoInputs(editor.read(), id).map((n) => n.id)).toEqual(['b', 'a'])
  await act(async () => editor.commands.removeEdges(['edge1']))
  expect(button('首尾帧').getAttribute('aria-disabled')).toBe('true')
  expect(host.querySelector('[role=status]')?.textContent).toContain('两张不同')
  await click('全能参考')
  expect(current().data.authoring?.videoMode).toBe('reference')
})
it('prioritizes a supported single clip for editing and mixed inputs for reference', () => {
  const image = media('photo'),
    video = media('clip', 6200)
  const suggested = (inputs: CanvasNode[], model = seed) =>
    suggestedVideoMode(inputs, videoModeIssues(inputs, model))
  expect(suggested([video])).toBe('edit')
  expect(suggested([video, image])).toBe('reference')
  expect(suggested([media('short', 2500)])).toBe('reference')
  expect(suggested([video], standard)).toBe('auto')
  expect(suggested([])).toBe('auto')
})

it('shares frame limits between canvas picking and inline mentions and allows already linked frames', async () => {
  const a = media('a'),
    b = media('b'),
    c = media('c'),
    clip = media('video', 5000)
  const { editor, id } = await mount([a, b])
  await click('首尾帧')
  const current = editor.read()
  const doc = { ...current, nodes: [...current.nodes, c, clip] }
  expect(referenceIssue(doc, id, a, seed)).toBeUndefined()
  expect(referenceIssue(doc, id, c, seed)).toContain('首尾帧')
  expect(referenceIssue(doc, id, clip, seed)).toBeTruthy()
  await click('全能参考')
  expect(
    referenceIssue({ ...doc, nodes: [...editor.read().nodes, c, clip] }, id, c, seed),
  ).toBeUndefined()
})
it('sets source duration, preserves candidate count, and returns to auto for a different model', async () => {
  const { editor, current, id } = await mount([media('source', 6200)])
  await click('视频编辑')
  expect(current().data.generation?.parameters).toMatchObject({ ratio: 'adaptive', duration: 7 })
  expect(videoParameterFields(seed.fields, 'edit').map((f) => f.key)).toEqual([
    'resolution',
    'audio',
  ])
  expect(countSlider().getAttribute('aria-valuemin')).toBe('1')
  expect(countSlider().getAttribute('aria-valuemax')).toBe('4')
  expect(countSlider().getAttribute('aria-valuetext')).toBe('1 条')
  await adjustCount('ArrowRight')
  expect(current().data.authoring?.videoCount).toBe(2)
  await adjustCount('End')
  await adjustCount('ArrowRight')
  expect(countSlider().getAttribute('aria-valuetext')).toBe('4 条')
  await act(async () => editor.commands.setModel(id, standard.id))
  expect(current().data.authoring).toMatchObject({ videoMode: 'auto', videoCount: 4 })
  expect(button('视频编辑').getAttribute('aria-description')).toContain('Seedance 2.5')
  await act(async () => editor.session.setState({ writable: false }))
  expect(countSlider().getAttribute('aria-disabled')).toBe('true')
  await adjustCount('Home')
  expect(current().data.authoring?.videoCount).toBe(4)
})
it('caps legacy counts without rewriting the original node and undoes a drag in one step', async () => {
  const { editor, id, current } = await mount()
  await act(async () => editor.commands.setAuthoring(id, { videoCount: 8 }))
  expect(countSlider().getAttribute('aria-valuetext')).toBe('4 条')
  expect(current().data.authoring?.videoCount).toBe(8)
  const track = countSlider().closest<HTMLElement>('[data-slot="range-slider"]')!
  track.getBoundingClientRect = () => new DOMRect(0, 0, 300, 32)
  for (const [type, clientX] of [
    ['pointerdown', 200],
    ['pointermove', 100],
    ['pointerup', 100],
  ] as const) {
    await act(async () => {
      track.dispatchEvent(new MouseEvent(type, { clientX, bubbles: true }))
    })
  }
  expect(current().data.authoring?.videoCount).toBe(2)
  await act(async () => editor.commands.undo())
  expect(current().data.authoring?.videoCount).toBe(8)
  expect(countSlider().getAttribute('aria-valuenow')).toBe('4')
})
it('submits only four candidates for a legacy eight-video draft', async () => {
  const editor = createCanvasEditor([seed])
  const id = editor.commands.add('video', { x: 0, y: 0 })!
  editor.commands.edit(id, '落日')
  editor.commands.setAuthoring(id, { videoCount: 8 })
  const submit = vi.fn<(nodeId: string) => Promise<void>>(async (nodeId) => {
    const result = media(crypto.randomUUID(), 5000).data.result
    if (result?.contentType !== 'video/mp4') throw Error('Missing video')
    editor.images.acceptTask(nodeId, {
      id: crypto.randomUUID(),
      requestId: crypto.randomUUID(),
      nodeId,
      kind: 'video',
      modelId: seed.id,
      modelName: seed.name,
      templateRevision: seed.revision,
      prompt: '落日',
      parameters: {},
      inputAssetIds: [],
      status: 'succeeded',
      progress: 100,
      errorCode: '',
      createdAt: result.createdAt,
      updatedAt: result.createdAt,
      result,
    })
  })
  await act(async () =>
    root.render(
      <EditorContext.Provider value={editor}>
        <ImageGenerationContext.Provider value={{ submit, refresh: () => {}, error: '' }}>
          <MediaGenerateButton nodeId={id} video />
        </ImageGenerationContext.Provider>
      </EditorContext.Provider>,
    ),
  )
  await act(async () => host.querySelector<HTMLButtonElement>('button[aria-label="生成"]')!.click())
  expect(submit).toHaveBeenCalledTimes(4)
  expect(host.querySelector('[role="alert"]')).toBeNull()
})
it('omits modes absent from the whole catalog and rejects duplicates or invalid media', async () => {
  await mount([], [standard])
  expect(host.querySelector('[aria-label="视频参考模式"]')?.textContent).toBe('自动参考')
  expect(videoModeIssues([media('a'), media('a')], seed).frames).toBeTruthy()
  expect(videoModeIssues([media('a'), media('b'), media('c', 5000)], seed).frames).toBeTruthy()
  expect(videoModeIssues([media('short', 3999)], seed).edit).toBeTruthy()
  expect(videoModeIssues([media('long', 30001)], seed).edit).toBeTruthy()
  expect(videoModeIssues([media('a'), media('b', 6000)], seed).final).toBeTruthy()
})
it('lets the drag sensors finish pointer gestures inside the prompt', async () => {
  await act(async () =>
    root.render(
      <PromptEditorFrame label="视频节点编辑器" toolbar={<span />}>
        {() => <span data-reference-sortable />}
      </PromptEditorFrame>,
    ),
  )
  const trigger = host.querySelector('[data-reference-sortable]')!
  for (const name of ['pointerup', 'pointercancel']) {
    const listener = vi.fn<(event: Event) => void>()
    document.addEventListener(name, listener)
    try {
      trigger.dispatchEvent(
        Object.assign(new Event(name, { bubbles: true }), { pointerType: 'mouse' }),
      )
      trigger.dispatchEvent(new Event(name, { bubbles: true }))
      expect(listener).toHaveBeenCalledOnce()
    } finally {
      document.removeEventListener(name, listener)
    }
  }
})

it.each(['image', 'video'] as const)(
  'keeps the %s prompt centered below its node at the canvas edges',
  async (type) => {
    // React Flow reads the viewport from the renderer's layout box, which jsdom leaves empty.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1280)
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(720)
    const editor = createCanvasEditor()
    const id = editor.commands.add(type, { x: 0, y: 0 })!
    const nodeTypes = { [type]: CanvasNodeView }
    const render = async (x: number, y: number, zoom: number) => {
      const node: FlowNode = {
        id,
        type,
        data: { nodeId: id },
        selected: true,
        position: { x, y },
        measured: { width: 320, height: 180 },
      }
      await act(async () =>
        root.render(
          <EditorContext.Provider value={editor}>
            <QueryClientProvider client={editor.queryClient}>
              <ReactFlow<FlowNode>
                width={1280}
                height={720}
                nodes={[node]}
                nodeTypes={nodeTypes}
                viewport={{ x: -80, y: 40, zoom }}
              />
            </QueryClientProvider>
          </EditorContext.Provider>,
        ),
      )
      const toolbar = host
        .querySelector('[data-prompt-editor-surface]')!
        .closest<HTMLElement>('.react-flow__node-toolbar')!
      expect(toolbar.style.translate).toBe('')
      expect(toolbar.className).not.toContain('transform-none')
      return toolbar.style.transform
    }
    expect(await render(80, 20, 1)).toBe('translate(160px, 252px) translate(-50%, 0%)')
    expect(await render(2400, 1160, 0.5)).toBe('translate(1200px, 722px) translate(-50%, 0%)')
  },
)
