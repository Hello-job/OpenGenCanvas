// @vitest-environment jsdom
import { act, useLayoutEffect, useState, type ComponentProps } from 'react'
import { createRoot, type Root } from 'react-dom/client'
const toast = vi.hoisted(() => ({
  info: vi.fn<(message: string, options?: { id?: string }) => void>(),
  error: vi.fn<(message: string, options?: { id?: string }) => void>(),
  dismiss: vi.fn<(id: string) => void>(),
}))
vi.mock('@opengencanvas/ui/components/ui/toast-provider', () => ({ useNotifications: () => toast }))
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { VideoEditorPanel } from '../components/workspace/video-editor-panel'
import type { PreviewStage } from '../components/preview/preview-stage'
import { useVideoEditor } from '../hooks/use-video-editor'
import { VideoEditor } from '../video-editor'

import { splitClip } from '../utils/timeline'
import { defaultTranslate } from '../video-editor-context'
import type { EditSource, VideoEditDocument } from '../types'

let shown: VideoEditDocument
let inlineId: string | undefined
let preview: ComponentProps<typeof PreviewStage>
vi.mock('../components/preview/preview-stage', () => ({
  PreviewStage: (props: ComponentProps<typeof PreviewStage>) => {
    preview = props
    inlineId = props.editing
    shown = props.doc
    return null
  },
}))
vi.mock('../components/timeline/video-clip-strip', () => ({
  VideoClipStrip: () => null,
}))
let root: Root
let container: HTMLDivElement
let session: ReturnType<typeof useVideoEditor>
function Harness({
  readOnly = false,
  connected = false,
}: {
  readOnly?: boolean
  connected?: boolean
}) {
  const [doc, setDoc] = useState<VideoEditDocument>({
    version: 1,
    clips: [
      {
        id: 'video',
        kind: 'video',
        start: 0,
        in: 0,
        out: 8,
        speed: 1,
        volume: 1,
        muted: false,
        fadeIn: 0,
        fadeOut: 0,
        source: {
          id: 'source',
          url: 'blob:test',
          label: 'Video',
          kind: 'video',
          duration: 8,
          width: 1920,
          height: 1080,
        },
      },
    ],
  })
  const currentSession = useVideoEditor({
    value: doc,
    onChange: setDoc,
    sources: connected ? [{ id: 'source', url: 'blob:test', label: 'Video', kind: 'video' }] : [],
    readOnly,
  })
  useLayoutEffect(() => {
    session = currentSession
  })
  return <VideoEditorPanel session={currentSession} mediaPanel={<div />} />
}
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => root.render(<Harness />))
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
async function click(label: string) {
  const button = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
    (item) => item.getAttribute('aria-label') === label || item.textContent === label,
  )
  expect(button).toBeDefined()
  await act(async () => button!.click())
}

it('previews scrub frames locally, cancels cleanly and seeks to the release point', async () => {
  const ruler = container.querySelector<HTMLElement>('[data-edit-timeline] [role="slider"]')!
  ruler.setPointerCapture = vi.fn<(id: number) => void>()
  ruler.hasPointerCapture = () => true
  ruler.releasePointerCapture = vi.fn<(id: number) => void>()
  let frame: FrameRequestCallback
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frame = cb
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  const pointer = (type: string, x: number) =>
    act(async () => {
      ruler.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x, buttons: 1 }))
    })
  const original = session.seekRequest
  await pointer('pointerdown', 80)
  expect(preview.time).toBe(1)
  await pointer('pointermove', 160)
  await pointer('pointermove', 240)
  await act(async () => frame(16))
  expect(preview.time).toBe(3)
  await act(async () => preview.onTime(3))
  expect(container.querySelector('[data-playhead-label]')?.textContent).toBe('00:03')
  expect(session.seekRequest).toBe(original)
  expect(session.time).toBe(0)
  await pointer('pointercancel', 240)
  expect(preview.time).toBe(0)
  expect(preview.skimTime).toBeUndefined()
  await pointer('pointerdown', 160)
  await pointer('pointermove', 240)
  await pointer('pointerup', 320)
  expect(session.seekRequest.time).toBe(4)
  expect(preview.time).toBe(4)
  expect(preview.skimTime).toBeUndefined()
})

it('restores the last open tool when clip selection changes while the sidebar is collapsed', async () => {
  const toggle = container.querySelector<HTMLButtonElement>(
    '[data-video-editor-controls] > button[aria-controls][aria-expanded]',
  )!
  const media = container.querySelector<HTMLButtonElement>(
    'button[aria-label="Media"][aria-pressed]',
  )!
  expect(media.getAttribute('aria-pressed')).toBe('true')
  await act(async () => toggle.click())
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  await click('Video')
  expect(session.selected).toBe('video')
  await act(async () => toggle.click())
  expect(media.getAttribute('aria-pressed')).toBe('true')
})

it('warns on each rejected linked edit without inserting an alert into the workspace', async () => {
  await act(async () => root.render(<Harness connected />))
  const warning = vi.spyOn(toast, 'info').mockClear()
  const first = session.doc.clips[0]
  if (first.kind !== 'video') throw new Error('Expected video')
  const second = { ...first, id: 'next', start: 8 }
  const grade = {
    id: 'a',
    trackId: 'grade',
    start: 1,
    duration: 2,
    colorAdjustment: { exposure: 0, contrast: 0, saturation: 0 },
  }
  await act(async () =>
    session.commit({
      ...session.doc,
      clips: [first, second],
      colorClips: [grade, { ...grade, id: 'b', start: 8 }],
    }),
  )
  const before = session.doc
  const trim = () =>
    act(async () => session.commit({ ...before, clips: [{ ...first, out: 2 }, second] }))
  await trim()
  expect(session.doc).toBe(before)
  expect(container.querySelector('[role="alert"]')).toBeNull()
  expect(warning).toHaveBeenCalledExactlyOnceWith(
    defaultTranslate('videoEditor.linkCollision'),
    expect.objectContaining({ id: expect.any(String) }),
  )
  await act(async () => session.setTime(1))
  expect(warning).toHaveBeenCalledTimes(1)
  await trim()
  expect(warning).toHaveBeenCalledTimes(2)
  expect(warning.mock.calls[1][1]?.id).toBe(warning.mock.calls[0][1]?.id)
})

it('keeps preview retry accessible after showing the error toast', async () => {
  await act(async () => root.render(<Harness connected />))
  const error = vi.spyOn(toast, 'error')
  await act(async () => preview.onError())
  expect(error).toHaveBeenCalledTimes(1)
  expect(container.querySelector('[role="alert"]')).toBeNull()
  await click(defaultTranslate('videoEditor.retryPreview'))
  expect(session.error).toBeNull()
})

it('keeps import retry in the toolbar and dismisses the toast on success', async () => {
  const [clip] = session.doc.clips
  if (clip.kind !== 'video') throw new Error('Expected video')
  const loadSource = vi
    .fn<() => Promise<EditSource>>()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(clip.source)
  const onChange = vi.fn<(doc: VideoEditDocument) => void>()
  const error = vi.spyOn(toast, 'error')
  const dismiss = vi.spyOn(toast, 'dismiss')
  await act(async () =>
    root.render(
      <VideoEditor
        value={{ version: 1, clips: [] }}
        sources={[clip.source]}
        services={{ loadSource }}
        autoImport
        onChange={onChange}
      />,
    ),
  )
  expect(error).toHaveBeenCalledTimes(1)
  expect(container.querySelector('[role="alert"]')).toBeNull()
  const retry = defaultTranslate('videoEditor.retryImport')
  expect(container.querySelector('header')?.textContent).toContain(retry)
  await click(retry)
  expect(onChange).toHaveBeenCalledOnce()
  expect(onChange.mock.calls[0][0].clips[0]).toMatchObject({ source: clip.source })
  expect(dismiss).toHaveBeenCalledWith(error.mock.calls[0][1]?.id)
  expect(container.querySelector('header')?.textContent).not.toContain(retry)
})

it('saves the exact stop position when a source disconnects during playback', async () => {
  await act(async () => root.render(<Harness connected />))
  await act(async () => session.setPlaying(true))
  expect(preview.playing).toBe(true)
  await act(async () => preview.onTime(1.9))

  await act(async () => root.render(<Harness />))
  expect(preview.playing).toBe(false)
  await act(async () => preview.onTime(2))

  await act(async () => root.render(<Harness connected />))
  expect(preview.playing).toBe(true)
  expect(preview.seekRequest.time).toBe(2)
})

it.each([
  ['Split at playhead', 0, 3, 2],
  ['Trim before playhead', 3, 8, 1],
  ['Trim after playhead', 0, 3, 1],
] as const)(
  'uses the rendered frame for %s while playback progress is pending',
  async (label, inPoint, outPoint, count) => {
    await act(async () => root.render(<Harness connected />))
    await act(async () => {
      session.setTime(2)
      session.setPlaying(true)
    })
    await act(async () => preview.onPlaybackFrame?.(3))
    expect(session.time).toBe(2)

    await click(label)
    expect(session.doc.clips).toHaveLength(count)
    expect(session.doc.clips[0]).toMatchObject({ in: inPoint, out: outPoint })
  },
)

it('previews a different shot while typing, commits once and undoes the grade', async () => {
  await act(async () => session.commit(splitClip(session.doc, 'video', 4, 'second')))
  await act(async () => session.setSelected('second'))
  const tab = Array.from(container.querySelectorAll<HTMLButtonElement>('[role=tab]')).find(
    (x) => x.textContent === 'Color',
  )
  await act(async () => tab!.click())
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Exposure"]')!
  await act(async () => {
    input.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '50')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(session.time).toBeGreaterThanOrEqual(4)
  expect(shown.clips[1]).toMatchObject({ colorAdjustment: { exposure: 1 } })
  expect(session.doc.clips[1]).not.toHaveProperty('colorAdjustment')
  await act(async () => input.blur())
  expect(session.doc.clips[1]).toMatchObject({
    colorAdjustment: { exposure: 1 },
  })
  await act(async () => session.undo())
  expect(shown.clips[1]).not.toHaveProperty('colorAdjustment')
})
it('opens color for the main shot at the playhead without a prior selection', async () => {
  await click('Color')
  const custom = Array.from(container.querySelectorAll<HTMLButtonElement>('[role=tab]')).find(
    (x) => x.textContent === 'Custom adjustments',
  )
  await act(async () => custom!.click())
  expect(container.querySelector('input[aria-label="Exposure"]')).not.toBeNull()
})

async function enter(label: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
  await act(async () => {
    input.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await act(async () => input.blur())
}

it('scales both axes from either dimension, preserves stretch and accepts off-canvas positions', async () => {
  const clip = session.doc.clips[0]
  if (clip.kind !== 'video') throw Error('missing video')
  await act(async () =>
    session.updateClip({
      ...clip,
      transform: { x: 0.5, y: 0.5, scale: 1, scaleY: 0.5 },
    }),
  )
  await act(async () => session.setSelected('video'))
  await enter('Width', '960')
  expect(session.doc.clips[0]).toMatchObject({
    transform: { scale: 0.5, scaleY: 0.25 },
  })
  await enter('Height', '540')
  await enter('Horizontal position X', '1200')
  expect(session.doc.clips[0]).toMatchObject({
    transform: { scale: 1, scaleY: 0.5, x: 1.125 },
  })
})

it('shows each clip settings panel immediately without fading or shifting it', async () => {
  await act(async () => session.setSelected('video'))
  const tabs = container.querySelectorAll<HTMLButtonElement>('.edit-clip-properties [role="tab"]')
  expect(tabs).toHaveLength(4)
  for (const tab of [tabs[1], tabs[2], tabs[3], tabs[0]]) {
    await act(async () => tab.click())
    const panel = document.getElementById(tab.getAttribute('aria-controls')!)!
    expect(panel.hidden).toBe(false)
    const style = getComputedStyle(panel)
    expect(style.opacity || '1').toBe('1')
    expect(style.transform || 'none').toBe('none')
  }
})

it('accepts gain above unity and signed units, limits fades and derives duration from speed', async () => {
  await act(async () => session.setSelected('video'))
  const tab = async (name: string) =>
    act(async () =>
      [...container.querySelectorAll<HTMLButtonElement>('[role=tab]')]
        .find((el) => el.textContent === name)!
        .click(),
    )
  await tab('Audio')
  await enter('Gain', '+20dB')
  await enter('Fade in (s)', '3s')
  await enter('Fade out (s)', '6s')
  expect(session.doc.clips[0]).toMatchObject({
    volume: 10,
    fadeIn: 3,
    fadeOut: 0,
  })
  await enter('Fade out (s)', '5s')
  expect(session.doc.clips[0]).toMatchObject({ fadeOut: 5 })
  await tab('Speed')
  const speedPanel = container.querySelector(
    '.edit-clip-properties [role="tabpanel"]:not([hidden])',
  )!
  expect(speedPanel.querySelector('details')).toBeNull()
  expect(speedPanel.querySelectorAll('input')).toHaveLength(2)
  await enter('Playback speed', '16x')
  expect(session.doc.clips[0]).toMatchObject({ speed: 16 })
  await enter('Duration (s)', '128s')
  expect(session.doc.clips[0]).toMatchObject({ speed: 1 / 16 })
})

async function openTrim() {
  const trim = [...container.querySelectorAll<HTMLElement>('.edit-clip-properties summary')].find(
    (item) => item.textContent === defaultTranslate('videoEditor.trimSection'),
  )!
  expect(trim.closest('[hidden]')).toBeNull()
  await act(async () => trim.click())
  expect(trim.closest('details')?.open).toBe(true)
}

it('edits precise source in and out points without changing playback speed', async () => {
  await act(async () => session.setSelected('video'))
  await openTrim()
  await enter(defaultTranslate('videoEditor.trimIn'), '1.25')
  await enter(defaultTranslate('videoEditor.trimOut'), '6.75')
  expect(session.doc.clips[0]).toMatchObject({ in: 1.25, out: 6.75, speed: 1 })
  await act(async () => session.undo())
  expect(session.doc.clips[0]).toMatchObject({ in: 1.25, out: 8 })
})

it.each(['audio', 'video'] as const)(
  'edits the exact start of an independent %s clip',
  async (kind) => {
    const source = session.doc.clips[0]
    if (source.kind !== 'video') throw Error('missing video')
    const layer = { ...source, kind, id: 'layer', overlay: kind === 'video' }
    await act(async () => {
      session.commit({ ...session.doc, clips: [source, layer] })
      session.setSelected(layer.id)
    })
    await openTrim()
    await enter(defaultTranslate('videoEditor.start'), '1.25')
    expect(session.doc.clips[1]).toMatchObject({ start: 1.25, in: 0, out: 8 })
  },
)

it('edits mixed clip properties in one undo and preserves unrelated color values', async () => {
  const first = session.doc.clips[0]
  if (first.kind !== 'video') throw Error('missing video')
  const second = {
    ...first,
    id: 'second',
    start: 8,
    opacity: 0.4,
    colorAdjustment: { exposure: 0, contrast: 35, saturation: 0 },
  }
  await act(async () => session.commit({ ...session.doc, clips: [first, second] }))
  await act(async () => session.setSelection(['video', 'second']))
  expect(container.querySelector<HTMLInputElement>('input[aria-label="Opacity"]')!.value).toBe('')
  await enter('Opacity', '100%')
  expect(session.doc.clips[1]).toMatchObject({ opacity: 1 })
  await act(async () => session.undo())
  expect(session.doc.clips[1]).toMatchObject({ opacity: 0.4 })
  const tab = [...container.querySelectorAll<HTMLButtonElement>('[role=tab]')].find(
    (x) => x.textContent === 'Color',
  )!
  await act(async () => tab.click())
  await enter('Exposure', '50')
  expect(session.doc.clips[0]).toMatchObject({
    colorAdjustment: { exposure: 1, contrast: 0 },
  })
  expect(session.doc.clips[1]).toMatchObject({
    colorAdjustment: { exposure: 1, contrast: 35 },
  })
  await click('麦田金')
  await enter('LUT intensity', '75')
  expect(session.doc.clips[0]).toMatchObject({
    colorAdjustment: {
      exposure: 1,
      contrast: 0,
      lut: { name: '麦田金', intensity: 75 },
    },
  })
  expect(session.doc.clips[1]).toMatchObject({
    colorAdjustment: {
      exposure: 1,
      contrast: 35,
      lut: { name: '麦田金', intensity: 75 },
    },
  })
})

it('adds an independent grade, writes live changes only on commit and deletes it without removing footage', async () => {
  await click('Color')
  await click('Add color clip')
  expect(session.doc.colorClips).toHaveLength(1)
  const layer = session.doc.colorClips![0]
  expect(layer).toMatchObject({ start: 0, duration: 8 })
  expect(container.querySelector('[data-color-clip]')).not.toBeNull()
  await enter('Exposure', '50')
  expect(session.doc.colorClips![0].colorAdjustment.exposure).toBe(1)
  expect(shown.colorClips![0].colorAdjustment.exposure).toBe(1)
  expect(session.doc.clips[0]).not.toHaveProperty('colorAdjustment')
  const press = async (key: string, ctrlKey = false) =>
    act(async () => {
      container
        .querySelector('[data-color-clip]')!
        .dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true }))
    })
  await act(async () => session.setTime(3))
  await press('b', true)
  expect(session.doc.colorClips?.map((c) => [c.start, c.duration])).toEqual([
    [0, 3],
    [3, 5],
  ])
  await press('Delete')
  expect(session.doc.colorClips).toHaveLength(1)
  expect(session.doc.clips).toHaveLength(1)
  await act(async () => session.undo())
  expect(session.doc.colorClips).toHaveLength(2)
})

it('clears the timeline drag overlay when the dragged grade is deleted', async () => {
  const grade = {
    id: 'g',
    trackId: 'g',
    start: 0,
    duration: 2,
    colorAdjustment: { exposure: 1, contrast: 0, saturation: 0 },
  }
  await act(async () => session.commit({ ...session.doc, colorClips: [grade] }))
  const timeline = container.querySelector<HTMLElement>('[data-edit-timeline]')!
  timeline.getBoundingClientRect = () => new DOMRect(0, 0, 800, 200)
  const button = container.querySelector<HTMLButtonElement>('[data-color-clip]')!
  button.setPointerCapture = vi.fn<(id: number) => void>()
  for (const [type, clientX] of [
    ['pointerdown', 120],
    ['pointermove', 200],
  ] as const) {
    await act(async () => {
      button.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          clientX,
          clientY: 40,
          buttons: 1,
        }),
      )
    })
  }
  await act(async () => {
    await new Promise(requestAnimationFrame)
  })
  expect(document.querySelector('[data-clip-ghost]')).not.toBeNull()
  await act(async () => {
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }))
  })
  expect(session.doc.colorClips).toHaveLength(0)
  expect(document.querySelector('[data-clip-ghost]')).toBeNull()
  expect(timeline.hasAttribute('data-moving-clips')).toBe(false)
})

it('reorders overlapping color tracks vertically without shifting clip timing', async () => {
  const colorClips = [
    { id: 'a', trackId: 'low', start: 0, duration: 4, exposure: 0.5 },
    { id: 'b', trackId: 'low', start: 4, duration: 4, exposure: 1 },
    { id: 'c', trackId: 'high', start: 0, duration: 8, exposure: -0.5 },
  ].map(({ exposure, ...clip }) => ({
    ...clip,
    colorAdjustment: { exposure, contrast: 0, saturation: 0 },
  }))
  const original = { ...session.doc, colorClips }
  await act(async () => session.commit(original))
  const rows = () => [...container.querySelectorAll<HTMLElement>('[data-edit-track-kind="color"]')]
  const order = () => rows().map((row) => row.dataset.editTrack)
  expect(order()).toEqual(['high', 'low'])
  expect(container.querySelector('[data-edit-track-grid]')!.getAttribute('style')).toContain(
    '26px 32px 32px',
  )
  for (const [i, row] of rows().entries())
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(92, 26 + i * 32, 708, 24))
  vi.spyOn(
    container.querySelector('[data-edit-timeline]')!,
    'getBoundingClientRect',
  ).mockReturnValue(new DOMRect(0, 0, 800, 200))
  const grade = container.querySelector<HTMLButtonElement>('[data-color-clip="a"]')!
  grade.setPointerCapture = vi.fn<(id: number) => void>()
  const pointer = (type: string, clientY: number) =>
    act(async () => {
      grade.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 150, clientY }))
    })
  await pointer('pointerdown', 70)
  await pointer('pointermove', 38)
  expect(session.doc.colorClips).toEqual(colorClips)
  await pointer('pointerup', 38)
  expect(order()).toEqual(['low', 'high'])
  expect(session.doc.colorClips).toEqual([colorClips[2], colorClips[0], colorClips[1]])
  expect(shown.colorClips).toEqual(session.doc.colorClips)
  expect(session.doc.clips).toEqual(original.clips)
  await act(async () => session.undo())
  expect(order()).toEqual(['high', 'low'])
  await act(async () => session.redo())
  expect(order()).toEqual(['low', 'high'])
  await act(async () => {
    grade.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowDown',
        altKey: true,
        bubbles: true,
      }),
    )
  })
  expect(order()).toEqual(['high', 'low'])
})

it('moves an existing title through the insertion gap above video and back above color', async () => {
  const title = {
    id: 'title',
    kind: 'text' as const,
    text: 'Existing title',
    start: 1,
    duration: 3,
    x: 0.5,
    y: 0.5,
    fontSize: 48,
    color: '#ffffff',
  }
  const doc = {
    ...session.doc,
    clips: [...session.doc.clips, title],
    colorClips: [
      {
        id: 'grade',
        trackId: 'grade',
        start: 0,
        duration: 8,
        colorAdjustment: { exposure: 1, contrast: 0, saturation: 0 },
      },
    ],
  }
  await act(async () => session.commit(doc))
  vi.spyOn(
    container.querySelector('[data-edit-timeline]')!,
    'getBoundingClientRect',
  ).mockReturnValue(new DOMRect(0, 0, 800, 200))
  const rows = () => [...container.querySelectorAll<HTMLElement>('[data-edit-track]')]
  const order = () => rows().map((row) => row.dataset.editTrack)
  const drag = async (from: number, to: number) => {
    for (const [i, row] of rows().entries())
      vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(92, 26 + i * 32, 708, row.dataset.editTrack === 'video' ? 64 : 24),
      )
    const button = container.querySelector<HTMLButtonElement>('[data-edit-clip="title"] > button')!
    button.setPointerCapture = vi.fn<(id: number) => void>()
    button.hasPointerCapture = vi.fn<(id: number) => boolean>(() => true)
    button.releasePointerCapture = vi.fn<(id: number) => void>()
    for (const [type, clientY] of [
      ['pointerdown', from],
      ['pointerup', to],
    ] as const)
      await act(async () => {
        button.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 160, clientY }))
      })
  }
  expect(order()).toEqual(['title', 'grade', 'video'])
  await drag(38, 88)
  expect(order()).toEqual(['grade', 'title', 'video'])
  expect(session.doc.clips.find((clip) => clip.id === title.id)).toEqual(title)
  expect(session.doc.colorClips).toEqual(doc.colorClips)
  expect(session.doc.tracks?.title?.colorTracksAbove).toBe(1)
  await drag(70, 26)
  expect(order()).toEqual(['title', 'grade', 'video'])
  await act(async () => session.undo())
  expect(order()).toEqual(['grade', 'title', 'video'])
})

it('drags speed relative to its current value and keeps exact quarter speed', async () => {
  await act(async () => session.setSelected('video'))
  await click('Speed')
  const track = container.querySelector<HTMLElement>(
    '[role="slider"][aria-label="Playback speed"]',
  )!.parentElement!
  track.getBoundingClientRect = () => new DOMRect(0, 0, 200, 32)
  const move = async (type: string, clientX: number) => {
    await act(async () => {
      track.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX }))
    })
  }
  await move('pointerdown', 150)
  await move('pointerup', 150)
  expect(session.doc.clips[0]).toMatchObject({ speed: 1 })
  await move('pointerdown', 150)
  await move('pointermove', 100)
  await move('pointerup', 100)
  expect(session.doc.clips[0]).toMatchObject({ speed: 0.25 })
  await act(async () => session.undo())
  expect(session.doc.clips[0]).toMatchObject({ speed: 1 })
})

it('previews without committing, then drops the exact preset even when names repeat', async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  const presets = [1, -1].map((exposure) => ({
    name: 'Same',
    color: { exposure, contrast: 0, saturation: 0 },
  }))
  await act(async () => session.commit({ ...session.doc, colorPresets: presets }))
  await click('Color')
  const card = container.querySelectorAll<HTMLButtonElement>('[aria-label="Same"]')[1]
  await act(async () => card.click())
  expect(shown.colorClips?.[0].colorAdjustment.exposure).toBe(-1)
  expect(session.doc.colorClips).toBeUndefined()
  await click('Color')
  expect(shown.colorClips?.length ?? 0).toBe(0)
  await click('Color')
  const payload = new Map<string, string>()
  const dataTransfer = {
    get types() {
      return [...payload.keys()]
    },
    setData: (key: string, value: string) => payload.set(key, value),
    getData: (key: string) => payload.get(key),
  }
  const dispatch = async (target: Element, type: string) => {
    await act(async () => {
      target.dispatchEvent(
        Object.assign(new MouseEvent(type, { bubbles: true, clientX: 92 }), {
          dataTransfer,
        }),
      )
    })
  }
  await dispatch(container.querySelectorAll('[aria-label="Same"]')[1], 'dragstart')
  expect([...payload.values()]).toEqual(['1'])
  await dispatch(container.querySelector('[data-edit-timeline]')!, 'drop')
  expect(session.doc.colorClips?.[0].colorAdjustment.exposure).toBe(-1)
})

it('routes toolbar trimming and splitting to the selected grade without cutting the underlying video', async () => {
  await click('Color')
  await click('Add color clip')
  const footage = session.doc.clips
  await act(async () => session.setTime(2))
  await click('Trim before playhead')
  await act(async () => session.setTime(6))
  await click('Trim after playhead')
  await act(async () => session.setTime(4))
  await click('Split at playhead')
  expect(session.doc.colorClips?.map((c) => [c.start, c.duration])).toEqual([
    [2, 2],
    [4, 2],
  ])
  expect(session.doc.clips).toEqual(footage)
})

it('copies a grade alone at the playhead without overwriting the original', async () => {
  await click('Color')
  await click('Add color clip')
  const press = async (key: string) =>
    act(async () => {
      container
        .querySelector('[data-color-clip]')!
        .dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true }))
    })
  await press('c')
  await act(async () => session.setTime(2))
  await press('v')
  const [first, second] = session.doc.colorClips!
  expect(second.start).toBe(2)
  expect(second.trackId).not.toBe(first.trackId)
  expect(second.colorAdjustment).toEqual(first.colorAdjustment)
  expect(session.doc.clips).toHaveLength(1)
})

it('reveals a later title when selected and when editing after seeking away', async () => {
  const title = {
    id: 'later',
    kind: 'text' as const,
    text: 'Later title',
    start: 1,
    duration: 2,
    x: 0.5,
    y: 0.5,
    fontSize: 48,
    color: '#ffffff',
  }
  await act(async () => session.commit({ ...session.doc, clips: [...session.doc.clips, title] }))
  await click('Later title')
  expect(session.time).toBe(1)
  await act(async () => session.setTime(1.7))
  await click('Later title')
  expect(session.time).toBe(1.7)
  await act(async () => session.setTime(0))
  const field = container.querySelector<HTMLTextAreaElement>('.edit-text-style textarea')!
  await act(async () => field.focus())
  expect(session.time).toBe(1)
  await act(async () => {
    container
      .querySelector('[data-edit-clip="later"] button')!
      .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  })
  expect(inlineId).toBe('later')
})

it('keeps the final Chinese composition when the text field loses focus before compositionend', async () => {
  await click('Text')
  await click('Add text')
  const field = container.querySelector<HTMLTextAreaElement>('.edit-text-style textarea')!
  await act(async () => {
    field.focus()
    field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
      field,
      '冬日来信',
    )
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(shown.clips.at(-1)).toMatchObject({ text: '冬日来信' })
  await act(async () => field.blur())
  expect(session.doc.clips.at(-1)).toMatchObject({ text: '冬日来信' })
})

it('auditions built-ins without saving, cancels on collection change and previews the same stack it adds', async () => {
  await click('Color')
  await click('深夜冷蓝')
  expect(shown.colorClips?.[0].colorAdjustment.lut?.intensity).toBe(50)
  expect(session.doc.colorClips).toBeUndefined()
  await click('Mine')
  expect(shown.colorClips?.length ?? 0).toBe(0)
  await click('Built-in presets')
  await click('Add color clip “深夜冷蓝”')
  await click('Preset library')
  await click('麦田金')
  const preview = shown.colorClips?.map((c) => c.colorAdjustment)
  expect(preview).toHaveLength(2)
  expect(session.doc.colorClips).toHaveLength(1)
  await click('Add color clip “麦田金”')
  expect(session.doc.colorClips?.map((c) => c.colorAdjustment)).toEqual(preview)
})

it('moves clips across text and color with the keyboard and restores the stack on undo', async () => {
  vi.stubGlobal('CSS', { escape: String })
  const main = session.doc.clips[0]
  if (main.kind !== 'video') throw new Error('Fixture requires video')
  const title = {
    id: 'title',
    kind: 'text' as const,
    text: 'Title',
    start: 0,
    duration: 2,
    x: 0.5,
    y: 0.5,
    color: '#fff',
    fontSize: 40,
  }
  const overlay = { ...main, id: 'pip', overlay: true }
  const color = {
    id: 'grade',
    trackId: 'grade',
    start: 0,
    duration: 2,
    colorAdjustment: { exposure: 1, contrast: 0, saturation: 0 },
  }
  await act(async () =>
    session.commit({
      ...session.doc,
      clips: [overlay, main, title],
      colorClips: [color],
    }),
  )
  const order = () =>
    Array.from(
      container.querySelectorAll<HTMLElement>('[data-edit-track]'),
      (el) => el.dataset.editTrack,
    )
  const move = async (id: string, key: string) => {
    await act(async () => {
      const rows = container.querySelectorAll<HTMLElement>('[data-edit-track]')
      rows.forEach((row, i) => {
        row.getBoundingClientRect = () => new DOMRect(92, 26 + 72 * i, 708, 64)
      })
      container
        .querySelector(`[data-edit-clip="${id}"] .edit-clip-content`)!
        .dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, altKey: true, key }))
    })
    await act(async () => {
      await new Promise(requestAnimationFrame)
    })
    expect(
      document.activeElement?.closest('[data-edit-clip]')?.getAttribute('data-edit-clip'),
    ).toBe(id)
  }
  expect(order()).toEqual(['title', 'grade', 'pip', 'video'])
  await move('pip', 'ArrowUp')
  expect(order()).toEqual(['title', 'pip', 'grade', 'video'])
  await move('title', 'ArrowDown')
  expect(order()).toEqual(['pip', 'title', 'grade', 'video'])
  expect(session.doc.clips).toEqual([overlay, main, title])
  expect(shown.trackOrder).toEqual(order())
  await act(async () => session.undo())
  expect(order()).toEqual(['title', 'pip', 'grade', 'video'])
  await act(async () => session.redo())
  expect(order()).toEqual(['pip', 'title', 'grade', 'video'])
})
