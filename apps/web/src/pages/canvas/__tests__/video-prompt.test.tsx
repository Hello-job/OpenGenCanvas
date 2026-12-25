// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useStore } from 'zustand'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ModelTemplate } from '@openmera/client/lib/models/parameters'
import { EditorContext } from '../components/context'
import { PromptEditorFrame } from '../components/prompt-editor-frame'
import { promptOffset } from '../components/media-prompt-toolbar'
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
  await click('8 条')
  expect(current().data.authoring?.videoCount).toBe(8)
  await act(async () => editor.commands.setModel(id, standard.id))
  expect(current().data.authoring).toMatchObject({ videoMode: 'auto', videoCount: 8 })
  expect(button('视频编辑').getAttribute('aria-description')).toContain('Seedance 2.5')
  await act(async () => editor.session.setState({ writable: false }))
  await click('1 条')
  expect(current().data.authoring?.videoCount).toBe(8)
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

it('positions the editor below, above or within the available viewport without moving the canvas', () => {
  expect(promptOffset(1280, 720, 640, 170, 340, 246)).toBe('0px 0px')
  expect(promptOffset(1280, 720, 1232, 461, 488, 246)).toBe('-294px -363px')
  expect(promptOffset(1280, 720, 172, 200, 423, 300)).toBe('170px -103px')
})
