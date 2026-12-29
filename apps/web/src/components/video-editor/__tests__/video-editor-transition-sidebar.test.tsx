// @vitest-environment jsdom
import { act, useLayoutEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useVideoEditor } from '../hooks/use-video-editor'
import { VideoEditorPanel } from '../components/workspace/video-editor-panel'
import {
  moveTransitionDragType,
  transitionDragType,
  useTransitionEditing,
} from '../hooks/use-transition-editing'
import { TransitionProperties } from '../components/transitions/transition-properties'
import { TransitionTrack } from '../components/transitions/transition-track'
import { normalizeEdit, editDuration } from '../utils/timeline'
import { TransitionSidebar } from '../components/transitions/transition-sidebar'
import type { MediaClip, VideoEditDocument } from '../types'

const shot = (id: string, duration: number): MediaClip => ({
  id,
  kind: 'video',
  source: {
    id,
    url: `${id}.mp4`,
    label: `Shot ${id}`,
    kind: 'video',
    duration,
    width: 1920,
    height: 1080,
  },
  start: 0,
  in: 0,
  out: duration,
  speed: 1,
  volume: 1,
  muted: false,
  fadeIn: 0,
  fadeOut: 0,
})
const clips = [shot('A', 3), shot('B', 0.4), shot('C', 4)]
const audio: MediaClip = { ...shot('music', 4), kind: 'audio' }
const documentWithClips = normalizeEdit({
  version: 1,
  clips: [...clips.slice(0, 2), audio, clips[2]],
})
vi.mock('../components/preview/preview-stage', () => ({
  PreviewStage: () => null,
}))
vi.mock('../components/timeline/video-clip-strip', () => ({
  VideoClipStrip: () => null,
}))
const onChange = vi.fn<(doc: VideoEditDocument) => void>()
let root: Root, host: HTMLDivElement
let session: ReturnType<typeof useVideoEditor>
let editing: ReturnType<typeof useTransitionEditing>
function Harness({
  initial = documentWithClips,
  disabled = false,
  panel = false,
}: {
  initial?: VideoEditDocument
  disabled?: boolean
  panel?: boolean
}) {
  const [doc, setDoc] = useState(initial)
  const currentSession = useVideoEditor({
    value: doc,
    sources: [],
    readOnly: disabled,
    onChange: (next) => {
      onChange(next)
      setDoc(next)
    },
  })
  const currentEditing = useTransitionEditing(currentSession, () => {})
  useLayoutEffect(() => {
    session = currentSession
    editing = currentEditing
  })
  if (panel) return <VideoEditorPanel session={currentSession} mediaPanel={<div />} />
  return (
    <section>
      <TransitionSidebar editing={currentEditing} zoom={200} />
      {currentEditing.active && (
        <TransitionProperties editing={currentEditing} seam={currentEditing.active} />
      )}
      <div>
        <TransitionTrack
          rowId="video"
          editing={currentEditing}
          zoom={200}
          visibleRange={{ start: 0, end: 20 }}
          onReplace={() => {}}
        />
      </div>
    </section>
  )
}
const button = (label: string) =>
  [...host.querySelectorAll('button')].find(
    (element) => element.textContent === label || element.getAttribute('aria-label') === label,
  )!

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn<() => void>(),
  })
  vi.clearAllMocks()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  delete (HTMLElement.prototype as Partial<HTMLElement>).scrollIntoView
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('auditions the nearest empty cut without committing, stops at its end, and adds only on request', async () => {
  await act(async () => root.render(<Harness />))
  expect(host.querySelectorAll('[draggable=true]')).toHaveLength(22)
  await act(async () => session.setTime(3.39))
  await act(async () => button('Cross dissolve').click())
  expect(onChange).not.toHaveBeenCalled()
  expect(session.playing).toBe(true)
  expect(session.time).toBeCloseTo(3)
  expect(editing.playbackEnd).toBeCloseTo(3.8)
  expect(editing.display.clips[3]).toMatchObject({
    start: 3.4,
    transition: { from: 'B', kind: 'dissolve', duration: 0.8 },
  })
  await act(async () => session.stop())
  expect(editing.display).toBe(session.doc)
  expect(session.canUndo).toBe(false)
  await act(async () => session.setTime(3.39))
  await act(async () => button('Add transition: Cross dissolve').click())
  expect(onChange).toHaveBeenCalledOnce()
  expect(editing.active?.right.id).toBe('C')
  expect(editDuration(session.doc)).toBeCloseTo(7.4)
  await act(async () => editing.clear())
  await act(async () => button('Add transition: Dip to black').click())
  expect(editing.active?.right.id).toBe('B')
  expect(editing.active?.right.transition).toMatchObject({
    kind: 'black',
    duration: 0.4,
    requestedDuration: 0.8,
  })
  await act(async () => button('Remove transition').click())
  expect(session.doc.clips[1]).not.toHaveProperty('transition')
  expect(session.doc.clips[3]).toMatchObject({ transition: { duration: 0.8 } })
  await act(async () => session.undo())
  expect(session.doc.clips[1]).toHaveProperty('transition')
})

it('keeps the library visible without cuts and protects read-only or hidden tracks', async () => {
  await act(async () => root.render(<Harness initial={{ version: 1, clips: [clips[0], audio] }} />))
  await act(async () => button('Add transition: Cross dissolve').click())
  expect(onChange).not.toHaveBeenCalled()
  await act(async () =>
    root.render(
      <Harness
        key="hidden"
        initial={{ ...documentWithClips, tracks: { video: { hidden: true } } }}
      />,
    ),
  )
  await act(async () => button('Add transition: Cross dissolve').click())
  expect(onChange).not.toHaveBeenCalled()
  await act(async () => root.render(<Harness key="locked" disabled />))
  expect(button('Cross dissolve').disabled).toBe(true)
  expect(button('Cross dissolve').draggable).toBe(false)
  expect(button('Add transition: Cross dissolve').disabled).toBe(true)
})

it('applies once to all eligible cuts without moving later shots, gaps, sound or overlays', async () => {
  const overlay = { ...shot('overlay', 2), overlay: true, start: 1 }
  const initial = normalizeEdit({
    version: 1,
    freeMain: true,
    clips: [
      shot('A', 0.4),
      overlay,
      shot('B', 2),
      audio,
      shot('C', 3),
      { ...shot('D', 2), start: 8 },
    ],
  })
  await act(async () => root.render(<Harness initial={initial} />))
  await act(async () => session.setTime(2.4))
  await act(async () => button('Add transition: Slide left').click())
  onChange.mockClear()
  await act(async () => editing.applyAll(editing.active!))
  expect(onChange).toHaveBeenCalledOnce()
  const result = session.doc
  expect(result.clips[1]).toBe(overlay)
  expect(result.clips[3]).toBe(audio)
  expect(result.clips[2]).toMatchObject({
    start: 0.4,
    transition: { from: 'A', kind: 'slideleft', duration: 0.8 },
  })
  expect(result.clips[4]).toMatchObject({
    start: 2.4,
    transition: { from: 'B', kind: 'slideleft', duration: 2 },
  })
  expect(result.clips[5]).toMatchObject({
    start: 8,
    gapBefore: expect.closeTo(2.6),
  })
  expect(result.clips[5]).not.toHaveProperty('transition')
})

it('previews duration edits without history, cancels, then replaces in place and keeps the duration', async () => {
  await act(async () => root.render(<Harness />))
  await act(async () => button('Add transition: Slide left').click())
  onChange.mockClear()
  await act(async () => editing.resize(editing.active!, 0.3, true))
  expect(editing.active?.right.transition?.duration).toBe(0.3)
  expect(onChange).not.toHaveBeenCalled()
  await act(async () => editing.resize(editing.active!, 0.8))
  expect(onChange).not.toHaveBeenCalled()
  expect(editing.active?.right.transition?.duration).toBe(0.8)
  const key = async (key: string) =>
    act(async () => {
      host
        .querySelector('[aria-label="Adjust transition start"]')!
        .dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    })
  await key('Home')
  expect(editing.active?.right.transition?.duration).toBe(0.1)
  await key('End')
  expect(editing.active?.right.transition?.duration).toBe(0.8)
  await key('ArrowLeft')
  expect(editing.active?.right.transition?.duration).toBe(0.7)
  await act(async () => editing.apply('white', false, editing.active))
  expect(editing.active?.right.transition).toMatchObject({
    kind: 'white',
    duration: 0.7,
  })
})

it('opens properties, deletes only the selected transition, and restores it on undo', async () => {
  await act(async () => root.render(<Harness panel />))
  await act(async () => button('Transition').click())
  await act(async () => button('Add transition: Zoom in').click())
  expect(host.querySelector('[aria-label="Transition duration (seconds)"]')).not.toBeNull()
  expect(session.selected).toBeNull()
  await act(async () => {
    host
      .querySelector('[data-transition-selected]')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }))
  })
  expect(session.doc.clips).toHaveLength(4)
  expect(session.doc.clips[1]).not.toHaveProperty('transition')
  await act(async () => session.undo())
  expect(session.doc.clips[1]).toHaveProperty('transition')
})

it('cancels audition on deselection and keeps the auditioned cut when adding during playback', async () => {
  await act(async () => root.render(<Harness />))
  await act(async () => session.setTime(3.39))
  await act(async () => editing.apply('white', true))
  expect(host.querySelector('[data-transition-range=C]')?.closest('[inert]')).toBeTruthy()
  await act(async () => editing.clear())
  expect(session.playing).toBe(false)
  expect(onChange).not.toHaveBeenCalled()
  await act(async () => session.setTime(3.39))
  await act(async () => editing.apply('white', true))
  expect(session.time).toBeCloseTo(3)
  await act(async () => editing.apply('white', false))
  expect(editing.active?.right.id).toBe('C')
  expect(onChange).toHaveBeenCalledOnce()
})

it('snaps within 32px on the overlay row and replaces only that cut in one undo step', async () => {
  const pip = (id: string, start: number) => ({
    ...shot(id, 1),
    start,
    overlay: true,
    trackId: 'pip',
  })
  const initial = normalizeEdit({
    version: 1,
    clips: [
      shot('A', 1),
      shot('B', 2),
      pip('P', 0),
      {
        ...pip('Q', 1),
        transition: { from: 'P', kind: 'white', duration: 0.6 },
      },
    ],
  })
  await act(async () => root.render(<Harness panel initial={initial} />))
  const timeline = host.querySelector<HTMLElement>('[data-edit-timeline]')!
  const row = host.querySelector<HTMLElement>('[data-edit-track="pip"]')!
  timeline.getBoundingClientRect = () => new DOMRect(0, 0, 900, 500)
  row.getBoundingClientRect = () => new DOMRect(88, 100, 812, 64)
  const drag = async (type: string, offset: number) =>
    act(async () => {
      row.dispatchEvent(
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
          clientX: 88 + 80 + offset,
          clientY: 132,
          dataTransfer: {
            types: [transitionDragType],
            getData: () => 'black',
            dropEffect: 'none',
          },
        }),
      )
    })
  await drag('dragover', 33)
  expect(host.querySelector('[data-transition-drop]')).toBeNull()
  await drag('drop', 33)
  expect(onChange).not.toHaveBeenCalled()
  await drag('dragover', 32)
  expect(host.querySelector('[data-transition-drop="Q"]')).toBeTruthy()
  await drag('drop', 12)
  expect(onChange).toHaveBeenCalledOnce()
  expect(session.doc.clips[1]).not.toHaveProperty('transition')
  expect(session.doc.clips[3]).toMatchObject({
    start: 1,
    transition: { from: 'P', kind: 'black', duration: 0.6 },
  })
  await act(async () => session.undo())
  expect(session.doc.clips[3]).toMatchObject({ transition: { kind: 'white' } })
})

it('keeps clip selection safe in the library and lets Escape dismiss only the audition', async () => {
  await act(async () => root.render(<Harness panel />))
  await act(async () => session.setSelected('A'))
  await act(async () => button('Transition').click())
  const tile = button('Cross dissolve')
  const press = async (key: string) =>
    act(async () => {
      tile.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    })
  await press('Delete')
  expect(onChange).not.toHaveBeenCalled()
  await act(async () => tile.click())
  expect(tile.closest('[data-transition-selected]')).toBeTruthy()
  await press('Escape')
  expect(session.playing).toBe(false)
  expect(tile.closest('[data-transition-selected]')).toBeNull()
  expect(onChange).not.toHaveBeenCalled()
})

it('moves an existing transition to a free cut in one undo step', async () => {
  const initial = normalizeEdit({
    version: 1,
    clips: [
      shot('A', 2),
      {
        ...shot('B', 2),
        transition: { from: 'A', kind: 'white', duration: 0.6 },
      },
      shot('C', 2),
      {
        ...shot('D', 2),
        transition: { from: 'C', kind: 'black', duration: 0.8 },
      },
    ],
  })
  await act(async () => root.render(<Harness panel initial={initial} />))
  const timeline = host.querySelector<HTMLElement>('[data-edit-timeline]')!
  const row = host.querySelector<HTMLElement>('[data-edit-track="video"]')!
  timeline.getBoundingClientRect = () => new DOMRect(0, 0, 900, 500)
  row.getBoundingClientRect = () => new DOMRect(92, 100, 808, 64)
  const source = row.querySelector('[data-transition-range="B"] button')!
  const payload = new Map<string, string>()
  const dataTransfer = {
    get types() {
      return [...payload.keys()]
    },
    getData: (type: string) => payload.get(type) ?? '',
    setData: (type: string, value: string) => payload.set(type, value),
    effectAllowed: 'none',
    dropEffect: 'none',
  }
  const drag = (element: Element, type: string, x: number) =>
    act(async () => {
      element.dispatchEvent(
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
          clientX: x,
          clientY: 130,
          dataTransfer,
        }),
      )
    })
  await drag(source, 'dragstart', 252)
  expect(dataTransfer.getData(moveTransitionDragType)).toBe('B')
  await drag(row, 'dragover', 572)
  expect(dataTransfer.dropEffect).toBe('none')
  await drag(row, 'drop', 572)
  expect(onChange).not.toHaveBeenCalled()
  await drag(row, 'dragover', 420)
  expect(host.querySelector('[data-transition-drop="C"]')).toBeTruthy()
  await drag(row, 'drop', 420)
  expect(onChange).toHaveBeenCalledOnce()
  expect(session.doc.clips[1]).not.toHaveProperty('transition')
  expect(session.doc.clips[2]).toMatchObject({
    start: 4,
    transition: { from: 'B', kind: 'white', duration: 0.6 },
  })
  expect(session.doc.clips[3]).toEqual(initial.clips[3])
  await act(async () => session.undo())
  expect(session.doc.clips).toEqual(initial.clips)
})

vi.mock('@opengencanvas/ui/components/ui/toast-provider', () => ({
  useNotifications: () => ({ info() {}, error() {}, dismiss() {} }),
}))
