// @vitest-environment jsdom
import { act, useLayoutEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { VideoEditorPanel } from '../components/workspace/video-editor-panel'
import { useVideoEditor } from '../hooks/use-video-editor'
import { createSubtitle, isSubtitle } from '../utils/subtitles'
import { clipHidden, splitClip, timelineRows } from '../utils/timeline'
import type { VideoEditDocument } from '../types'
import { defaultTranslate } from '../video-editor-context'

vi.mock('../components/preview/preview-stage', () => ({
  PreviewStage: () => null,
}))
vi.mock('../components/timeline/video-clip-strip', () => ({
  VideoClipStrip: () => null,
}))
let root: Root
let container: HTMLDivElement
let session: ReturnType<typeof useVideoEditor>
function Harness({
  readOnly = false,
  expanded = false,
}: {
  readOnly?: boolean
  expanded?: boolean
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
    sources: [],
    readOnly,
  })
  useLayoutEffect(() => {
    session = currentSession
  })
  return <VideoEditorPanel session={currentSession} mediaPanel={expanded ? <div /> : undefined} />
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
})
async function click(label: string) {
  const button = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
    (item) => item.getAttribute('aria-label') === label || item.textContent === label,
  )
  expect(button).toBeDefined()
  await act(async () => button!.click())
}

it('creates and selects a new subtitle row on each toolbar click, with undo and redo', async () => {
  await act(async () => {
    session.setTime(2)
    session.setPlaying(true)
  })
  await click('Subtitles')
  const first = session.doc.clips.filter(isSubtitle)[0]
  expect(first).toMatchObject({ start: 2, duration: 3, trackId: first.id })
  expect(session.selected).toBe(first.id)
  expect(session.playing).toBe(false)
  expect(container.querySelector('textarea[aria-label="Subtitle 1 content"]')).not.toBeNull()
  await click('Subtitles')
  const second = session.doc.clips.filter(isSubtitle)[1]
  expect(second.trackId).not.toBe(first.trackId)
  expect(timelineRows(session.doc).filter((row) => row.clips.some(isSubtitle))).toHaveLength(2)
  expect(session.selected).toBe(second.id)
  await click('Undo')
  expect(session.doc.clips.filter(isSubtitle)).toEqual([first])
  await click('Redo')
  expect(session.doc.clips.filter(isSubtitle)).toHaveLength(2)
})

it('appends sentences to the selected track, keeping its style and visibility isolated', async () => {
  await click('Subtitles')
  await click('Subtitles')
  const [first, second] = session.doc.clips.filter(isSubtitle)
  await click('Add sentence')
  const third = session.doc.clips.filter(isSubtitle)[2]
  expect(third).toMatchObject({ trackId: second.trackId, start: 3 })
  await act(async () => session.updateClip({ ...third, color: '#ff0000' }))
  expect(session.doc.clips.find((clip) => clip.id === first.id)).toEqual(first)
  expect(
    session.doc.clips
      .filter(isSubtitle)
      .slice(1)
      .every((clip) => clip.color === '#ff0000'),
  ).toBe(true)
  await act(async () => session.commit(splitClip(session.doc, second.id, 1, 'split')))
  expect(timelineRows(session.doc).find((row) => row.id === second.trackId)?.clips).toHaveLength(3)
  await act(async () =>
    session.commit({
      ...session.doc,
      tracks: { [second.trackId!]: { hidden: true } },
    }),
  )
  expect(clipHidden(session.doc, first)).toBe(false)
  expect(clipHidden(session.doc, third)).toBe(true)
})

it('drags a cue between subtitle tracks and inserts a separate subtitle track above video', async () => {
  const cue = createSubtitle('cue', 'Move this cue', 1, 2)
  const sibling = createSubtitle('sibling', 'Stays on source', 4, 1)
  const target = {
    ...createSubtitle('target', 'Stays on destination', 5, 1),
    trackId: 'destination',
  }
  await act(async () =>
    session.commit({
      ...session.doc,
      clips: [...session.doc.clips, cue, sibling, target],
      colorClips: [
        {
          id: 'grade',
          trackId: 'grade',
          start: 0,
          duration: 8,
          colorAdjustment: { exposure: 1, contrast: 0, saturation: 0 },
        },
      ],
    }),
  )
  const timeline = container.querySelector<HTMLElement>('[data-edit-timeline]')!
  timeline.getBoundingClientRect = () => new DOMRect(0, 0, 800, 250)
  const rows = () => [...timeline.querySelectorAll<HTMLElement>('[data-edit-track]')]
  const order = () => rows().map((row) => row.dataset.editTrack)
  const current = () => session.doc.clips.find((clip) => clip.id === cue.id)
  const drag = async (from: string, to: string, toOffset: number) => {
    for (const [i, row] of rows().entries()) {
      row.getBoundingClientRect = () => new DOMRect(92, 26 + i * 32, 708, 24)
    }
    const top = (id: string) =>
      rows()
        .find((row) => row.dataset.editTrack === id)!
        .getBoundingClientRect().top
    const button = timeline.querySelector<HTMLButtonElement>(
      '[data-edit-clip="cue"] > .edit-clip-content',
    )!
    button.setPointerCapture = vi.fn<(id: number) => void>()
    button.hasPointerCapture = vi.fn<(id: number) => boolean>(() => true)
    button.releasePointerCapture = vi.fn<(id: number) => void>()
    for (const [type, y] of [
      ['pointerdown', top(from) + 12],
      ['pointerup', top(to) + toOffset],
    ] as const) {
      await act(async () => {
        button.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 160, clientY: y }))
      })
    }
  }

  await drag('subtitles', target.trackId, 12)
  expect(current()).toEqual({ ...cue, trackId: target.trackId })
  await drag(target.trackId, 'video', 0)
  const moved = current()
  expect(moved?.trackId).not.toBe(target.trackId)
  expect(moved).toEqual({ ...cue, trackId: moved?.trackId })
  expect(order()).toEqual(['subtitles', target.trackId, 'grade', moved?.trackId, 'video'])
  expect(session.doc.clips).toEqual(expect.arrayContaining([target, sibling]))
  await act(async () => session.undo())
  expect(current()).toEqual({ ...cue, trackId: target.trackId })
  await act(async () => session.undo())
  expect(current()).toEqual(cue)
})

it('clamps new cues at the end and disables creation in read-only mode', async () => {
  await act(async () => session.setTime(8))
  await click('Subtitles')
  const cue = session.doc.clips.filter(isSubtitle)[0]
  expect(cue.start).toBeCloseTo(7.9)
  expect(cue.duration).toBeCloseTo(0.1)
  expect(session.time).toBeCloseTo(7.9)
  await act(async () => root.render(<Harness readOnly />))
  await click('Subtitles')
  expect(session.doc.clips.filter(isSubtitle)).toHaveLength(1)
})

it('toggles the left panel from the tool rail and restores the selected tool', async () => {
  await act(async () => session.commit({ version: 1, clips: [] }))
  await act(async () => root.render(<Harness expanded />))
  await click('Subtitles')
  const tools = container.querySelector('[role="group"][data-video-editor-controls]')!
  const toggle = tools.querySelector<HTMLButtonElement>('button[aria-controls]')!
  const sidebar = document.getElementById(toggle.getAttribute('aria-controls')!)!
  expect(sidebar.querySelector('[data-subtitle-preset]')).not.toBeNull()

  await act(async () => toggle.click())
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(sidebar.hidden).toBe(true)

  await act(async () => toggle.click())
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  expect(sidebar.hidden).toBe(false)
  expect(sidebar.querySelector('[data-subtitle-preset]')).not.toBeNull()

  await click('Subtitles')
  expect(sidebar.hidden).toBe(true)
  await act(async () => toggle.click())
  expect(sidebar.hidden).toBe(false)
})

it.each([false, true])(
  'creates a styled manual subtitle track with empty project = %s',
  async (empty) => {
    if (empty) await act(async () => session.commit({ version: 1, clips: [] }))
    await act(async () => root.render(<Harness expanded />))
    await click('Subtitles')
    expect(container.querySelectorAll('[data-subtitle-preset]')).toHaveLength(16)
    expect(container.querySelector<HTMLButtonElement>('[role=tab][disabled]')?.textContent).toBe(
      'Style',
    )
    const setup = container.querySelector('.edit-subtitles')!
    expect(setup.querySelector('[role=combobox], [role=switch]')).toBeNull()
    await click('Product ad')
    expect(session.doc.clips.filter(isSubtitle)).toHaveLength(0)
    await click(defaultTranslate('videoEditor.addManualSubtitle'))
    const fields = document.querySelectorAll<HTMLTextAreaElement>('[role=dialog] textarea')
    expect(fields).toHaveLength(1)
    const text = '你好\nHello'
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(
        fields[0],
        text,
      )
      fields[0].dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () =>
      document.querySelector<HTMLButtonElement>('[role=dialog] button[type=submit]')!.click(),
    )
    expect(session.doc.clips.filter(isSubtitle)).toMatchObject([
      { text, fontFamily: 'Impact', start: 0, duration: 3 },
    ])
    expect(session.selected).toBe(session.doc.clips.filter(isSubtitle)[0].id)
    async function addAndUndoSentence() {
      await click('Add sentence')
      expect(session.doc.clips[1]).toMatchObject({ start: 3, duration: 3 })
      await act(async () => session.undo())
    }
    if (empty) await addAndUndoSentence()
    await click('New track')
    expect(container.querySelectorAll('[data-subtitle-preset]')).toHaveLength(16)
    await click('Cancel')
    expect(session.doc.clips.filter(isSubtitle)).toHaveLength(1)
    await act(async () => session.undo())
    expect(container.querySelectorAll('[data-subtitle-preset]')).toHaveLength(16)
  },
)

it('starts an empty project from a title preset and supports undo', async () => {
  await act(async () => session.commit({ version: 1, clips: [] }))
  await act(async () => root.render(<Harness expanded />))
  await click('Text')
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[data-text-preset="movie"]')!.click(),
  )
  expect(session.doc.clips).toMatchObject([
    { kind: 'text', presetId: 'movie', start: 0, duration: 3 },
  ])
  expect(session.selected).toBe(session.doc.clips[0].id)
  await click('Text presets')
  await click('Add text to this track')
  expect(session.doc.clips[1]).toMatchObject({ start: 3, duration: 3 })
  await act(async () => session.undo())
  await act(async () => session.undo())
  expect(session.doc.clips).toEqual([])
})

it.each([
  { time: 4, start: 4 },
  { time: 1, start: 3 },
])(
  'adds and styles titles, then finds space on the same row when dropped at $time seconds',
  async ({ time, start }) => {
    await act(async () => root.render(<Harness expanded />))
    await click('Text')
    const tile = () =>
      container.querySelector<HTMLButtonElement>('[data-text-preset="movie"][draggable=true]')!
    await act(async () => tile().click())
    const first = session.doc.clips[1]
    expect(first).toMatchObject({ kind: 'text', presetId: 'movie', start: 0 })
    await act(async () =>
      container.querySelector<HTMLButtonElement>('.edit-text-style button[aria-expanded]')!.click(),
    )
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('.edit-text-style [data-text-preset="classic"]')!
        .click(),
    )
    expect(session.doc.clips).toHaveLength(2)
    expect(session.doc.clips[1]).toMatchObject({ presetId: 'classic' })
    const row = container.querySelector<HTMLElement>(`[data-edit-track="${first.id}"]`)!
    row.getBoundingClientRect = () => new DOMRect(88, 100, 900, 40)
    await act(async () => {
      row.dispatchEvent(
        Object.assign(new Event('drop', { bubbles: true, cancelable: true }), {
          clientX: 88 + time * 80,
          clientY: 120,
          dataTransfer: {
            types: ['application/x-opengencanvas-text-preset'],
            getData: () => 'slogan',
          },
        }),
      )
    })
    expect(session.doc.clips[2]).toMatchObject({
      trackId: first.id,
      start,
      presetId: 'slogan',
    })
    await act(async () => session.undo())
    expect(session.doc.clips).toHaveLength(2)
  },
)

it('inserts a new title in the gap between a grade and the main row', async () => {
  await act(async () =>
    session.commit({
      ...session.doc,
      colorClips: [
        {
          id: 'g',
          trackId: 'grade',
          start: 0,
          duration: 8,
          colorAdjustment: { exposure: 1, contrast: 0, saturation: 0 },
        },
      ],
    }),
  )
  const grid = container.querySelector<HTMLElement>('[data-edit-track-grid]')!
  for (const [i, row] of Array.from(
    grid.querySelectorAll<HTMLElement>('[data-edit-track]'),
  ).entries())
    row.getBoundingClientRect = () => new DOMRect(96, 100 + 32 * i, 900, 24)
  await act(async () => {
    grid.dispatchEvent(
      Object.assign(
        new MouseEvent('drop', {
          bubbles: true,
          cancelable: true,
          clientX: 256,
          clientY: 128,
        }),
        {
          dataTransfer: {
            types: ['application/x-opengencanvas-text-preset'],
            getData: () => 'slogan',
          },
        },
      ),
    )
  })
  const title = session.doc.clips[1]
  expect(title).toMatchObject({ kind: 'text', start: 2, presetId: 'slogan' })
  expect(timelineRows(session.doc).map((r) => r.id)).toEqual(['grade', title.id, 'video'])
})

it('edits mixed titles together without copying content, timing or unrelated animation phases', async () => {
  await act(async () => root.render(<Harness expanded />))
  const first = {
    kind: 'text' as const,
    id: 'a',
    start: 0,
    duration: 2,
    text: 'First',
    x: 0.5,
    y: 0.5,
    fontSize: 48,
    color: '#ffffff',
    backgroundOpacity: 27,
  }
  const second = {
    ...first,
    id: 'b',
    start: 3,
    text: 'Other',
    backgroundOpacity: 55,
    fontSize: 65,
    fontWeight: 400,
    italic: true,
    animation: { loop: { kind: 'wave' as const, duration: 1 } },
  }
  await act(async () =>
    session.commit({
      ...session.doc,
      clips: [...session.doc.clips, first, second],
    }),
  )
  await act(async () => session.setSelection(['a', 'b']))
  expect(container.querySelector('textarea')?.value).toBe('')
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Background opacity"]')!
  expect(input.placeholder).toBe('Multiple values')
  expect(input.value).toBe('')
  await act(async () => {
    input.focus()
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '27')
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  expect(session.doc.clips[2]).toMatchObject({ backgroundOpacity: 55 })
  await act(async () => input.blur())
  expect(session.doc.clips.slice(1)).toMatchObject([
    { ...first, backgroundOpacity: 27 },
    { ...second, backgroundOpacity: 27 },
  ])
  await act(async () => session.undo())
  expect(session.doc.clips.slice(1)).toEqual([first, second])
  const bold = container.querySelector<HTMLButtonElement>('button[aria-label="Bold"]')!
  expect(bold.getAttribute('aria-pressed')).toBe('false')
  await act(async () => bold.click())
  expect(session.doc.clips.slice(1)).toMatchObject([
    { fontWeight: 600 },
    { fontWeight: 600, italic: true },
  ])
})

vi.mock('@opengencanvas/ui/components/ui/toast-provider', () => ({
  useNotifications: () => ({ info() {}, error() {}, dismiss() {} }),
}))
