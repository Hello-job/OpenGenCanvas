// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { EditTimeline } from '../components/timeline/edit-timeline'
import { normalizeEdit, timelineRows } from '../utils/timeline'
import type { MediaClip, VideoEditDocument } from '../types'

function shot(id: string, start: number, duration: number, trackId?: string): MediaClip {
  return {
    id,
    kind: 'video',
    start,
    in: 0,
    out: duration,
    speed: 1,
    volume: 1,
    muted: true,
    fadeIn: 0,
    fadeOut: 0,
    ...(trackId && { overlay: true, trackId }),
    source: {
      id,
      label: id,
      url: id,
      kind: 'image',
      duration,
      width: 320,
      height: 180,
    },
  }
}

let root: Root
let host: HTMLDivElement
const commit = vi.fn<(next: VideoEditDocument) => void>()
let frames: Set<FrameRequestCallback>
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  frames = new Set()
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.add(cb)
    return cb
  })
  vi.stubGlobal('cancelAnimationFrame', (cb: FrameRequestCallback) => frames.delete(cb))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  commit.mockClear()
})
async function render(clips: MediaClip[], handle = '.edit-clip-content', freeMain = false) {
  await act(async () =>
    root.render(
      <TooltipProvider>
        <EditTimeline
          doc={{ version: 1, clips, freeMain }}
          selected="a"
          time={0}
          disabled={false}
          playing={false}
          zoom={100}
          snapping
          onZoom={vi.fn<() => void>()}
          onSelect={vi.fn<() => void>()}
          onSeek={vi.fn<(time: number) => void>()}
          onCommit={commit}
        />
      </TooltipProvider>,
    ),
  )
  const timeline = host.querySelector('section')!
  timeline.getBoundingClientRect = () => new DOMRect(0, 0, 900, 400)
  const rows = Array.from(host.querySelectorAll<HTMLElement>('[data-edit-track]'))
  const reads = rows.map((row, i) =>
    vi.spyOn(row, 'getBoundingClientRect').mockReturnValue(new DOMRect(92, 26 + i * 72, 808, 64)),
  )
  const clip = host.querySelector<HTMLElement>('[data-edit-clip="a"]')!
  const top = 26 + 72 * rows.findIndex((row) => row.contains(clip))
  clip.getBoundingClientRect = () => new DOMRect(92, top, 400, 64)
  const button = clip.querySelector<HTMLButtonElement>(handle)!
  button.setPointerCapture = vi.fn<(id: number) => void>()
  button.hasPointerCapture = () => true
  button.releasePointerCapture = vi.fn<(id: number) => void>()
  const pointer = (type: string, x: number, y = top + 32) =>
    act(async () => {
      button.dispatchEvent(
        new MouseEvent(type, {
          bubbles: true,
          buttons: 1,
          clientX: x,
          clientY: y,
        }),
      )
    })
  return { timeline, reads, pointer, button }
}
const frame = () =>
  act(async () => {
    const callbacks = [...frames]
    frames.clear()
    callbacks.forEach((cb) => cb(16))
  })

it('previews an insertion by grab point and commits the same order once', async () => {
  const { pointer } = await render([shot('a', 0, 4), shot('b', 4, 1), shot('c', 5, 1)])
  await pointer('pointerdown', 392)
  await pointer('pointermove', 394)
  await frame()
  expect(document.querySelector('[data-clip-ghost]')).toBeNull()
  await pointer('pointermove', 552)
  await frame()
  expect(document.querySelector('[data-clip-ghost]')).not.toBeNull()
  expect(host.querySelector<HTMLElement>('[data-clip-placeholder]')?.style.left).toBe('100px')
  expect(host.querySelector<HTMLElement>('[data-edit-clip="b"]')?.style.transform).toContain(
    '-400px',
  )
  expect(host.querySelector('[data-edit-clip="b"] img')).not.toBeNull()
  expect(commit).not.toHaveBeenCalled()
  await pointer('pointerup', 552)
  expect(commit).toHaveBeenCalledOnce()
  const next = normalizeEdit(commit.mock.calls[0][0])
  expect(next.clips.map((c) => [c.id, c.start])).toEqual([
    ['b', 0],
    ['a', 1],
    ['c', 5],
  ])
  expect(document.querySelector('[data-clip-ghost]')).toBeNull()
})

it('keeps the out point fixed during magnetic left trim and closes the gap on release', async () => {
  const { pointer } = await render([shot('a', 0, 4), shot('b', 4, 1)], '[aria-label="Trim start"]')
  await pointer('pointerdown', 92)
  await pointer('pointermove', 192)
  await frame()
  const clip = host.querySelector<HTMLElement>('[data-edit-clip="a"]')!
  expect(clip.style.left).toBe('100px')
  expect(clip.style.width).toBe('300px')
  await pointer('pointerup', 192)
  expect(commit.mock.calls[0][0].clips[0]).toMatchObject({
    start: 0,
    in: 1,
    out: 4,
  })
  expect(commit.mock.calls[0][0].clips[1].start).toBe(3)
})

it('snaps the closest edge and includes scrolling in the release position', async () => {
  const { pointer, timeline } = await render([
    shot('a', 0, 1, 'a'),
    shot('b', 2.06, 1, 'b'),
    shot('c', 3.01, 1, 'c'),
  ])
  await pointer('pointerdown', 120)
  await pointer('pointermove', 280)
  timeline.scrollLeft = 40
  await pointer('pointerup', 280)
  await frame()
  expect(commit.mock.calls[0][0].clips[0].start).toBeCloseTo(2.01)
  expect(document.querySelector('[data-clip-ghost]')).toBeNull()
})

it('measures rows once per cross-track gesture and cancels with Escape', async () => {
  const { pointer, reads, button } = await render([shot('a', 0, 1, 'a'), shot('b', 4, 1, 'b')])
  await pointer('pointerdown', 120)
  for (const x of [150, 170, 190]) {
    await pointer('pointermove', x, 58)
    await frame()
    const placeholder = host.querySelector<HTMLElement>(
      '[data-edit-track="b"] [data-clip-placeholder]',
    )
    expect(placeholder?.style.transform).toContain(`${x - 120}px`)
  }
  for (const read of reads) expect(read).toHaveBeenCalledOnce()
  await act(async () => {
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  await pointer('pointerup', 200, 58)
  expect(commit).not.toHaveBeenCalled()
  expect(document.querySelector('[data-clip-ghost]')).toBeNull()
})

it('does not create an undo step when released back in the original slot', async () => {
  const { pointer } = await render([shot('a', 0, 4), shot('b', 4, 1)])
  await pointer('pointerdown', 392)
  await pointer('pointermove', 552)
  await frame()
  expect(host.querySelector<HTMLElement>('[data-clip-placeholder]')?.style.left).toBe('100px')
  await pointer('pointerup', 425)
  expect(commit).not.toHaveBeenCalled()
  expect(host.querySelector('[data-clip-placeholder]')).toBeNull()
  expect(document.querySelector('[data-clip-ghost]')).toBeNull()
})

it('checks the snapped landing position before offering a new track', async () => {
  const { pointer } = await render([shot('a', 0, 1, 'a'), shot('b', 2, 1, 'b')])
  await pointer('pointerdown', 120)
  await pointer('pointermove', 225, 58)
  await frame()
  const placeholder = host.querySelector<HTMLElement>(
    '[data-edit-track="b"] [data-clip-placeholder]',
  )
  expect(placeholder?.style.transform).toContain('100px')
  await pointer('pointerup', 225, 58)
  expect(commit.mock.calls[0][0].clips[0]).toMatchObject({
    start: 1,
    trackId: 'b',
  })
})

it('shows an invalid landing and discards the draft when capture is lost', async () => {
  const { pointer } = await render([shot('a', 0, 1, 'a'), shot('b', 2, 1, 'a')])
  await pointer('pointerdown', 120)
  await pointer('pointermove', 260)
  await frame()
  expect(document.querySelector('[data-clip-ghost][data-drop-allowed="false"]')).not.toBeNull()
  expect(host.querySelector('[data-clip-placeholder]')).toBeNull()
  await pointer('lostpointercapture', 260)
  await pointer('pointerup', 260)
  expect(commit).not.toHaveBeenCalled()
  expect(document.querySelector('[data-clip-ghost]')).toBeNull()
})

it('moves an overlay above its neighbor directly from the clip without a track handle', async () => {
  const { pointer } = await render([shot('a', 0, 2, 'lower'), shot('b', 0, 2, 'upper')])
  expect(host.querySelector('[data-track-handle]')).toBeNull()
  await pointer('pointerdown', 180, 130)
  await pointer('pointermove', 180, 30)
  await frame()
  expect(
    host.querySelector('[data-edit-track="upper"] [data-track-insertion-guide]'),
  ).not.toBeNull()
  await pointer('pointerup', 180, 30)
  expect(commit).toHaveBeenCalledOnce()
  expect(timelineRows(commit.mock.calls[0][0]).map((row) => row.id)).toEqual([
    'lower',
    'upper',
    'video',
  ])
})

it('keeps only mute and visibility buttons beside the track and both trim handles on the clip', async () => {
  await render([shot('a', 0, 2)])
  const controls = host.querySelector(
    '[role="slider"][aria-orientation="vertical"]',
  )!.parentElement!
  expect(controls.querySelectorAll('button')).toHaveLength(2)
  expect(controls.querySelector('[aria-label="Mute"]')).not.toBeNull()
  expect(controls.querySelector('[aria-label="Hide track"]')).not.toBeNull()
  expect(host.querySelectorAll('[data-edit-clip="a"] .edit-trim-handle')).toHaveLength(2)
  expect(commit).not.toHaveBeenCalled()
})

it('can lift the only clip with the keyboard', async () => {
  const { button } = await render([shot('a', 0, 2)])
  await act(async () => {
    button.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'ArrowUp',
        altKey: true,
        bubbles: true,
      }),
    )
  })
  expect(commit).toHaveBeenCalledOnce()
  expect(commit.mock.calls[0][0].clips[0]).toMatchObject({
    overlay: true,
    start: 0,
  })
})

it('lifts the last main clip by dragging into empty space below the tracks', async () => {
  const { pointer } = await render([shot('a', 0, 4)])
  await pointer('pointerdown', 180)
  await pointer('pointermove', 180, 190)
  await frame()
  expect(
    host.querySelector('[data-edit-track="video"] [data-track-insertion-guide]'),
  ).not.toBeNull()
  await pointer('pointerup', 180, 190)
  expect(commit.mock.calls[0][0].clips[0]).toMatchObject({
    overlay: true,
    start: 0,
  })
})

it('automatically opens a layer on a free-main collision without moving the other shot', async () => {
  const { pointer } = await render([shot('a', 0, 1), shot('b', 2, 1)], undefined, true)
  await pointer('pointerdown', 120)
  await pointer('pointermove', 280)
  await frame()
  expect(
    host.querySelector('[data-edit-track="video"] [data-track-insertion-guide]'),
  ).not.toBeNull()
  await pointer('pointerup', 280)
  const next = normalizeEdit(commit.mock.calls[0][0])
  expect(next.clips.find((c) => c.id === 'a')).toMatchObject({
    overlay: true,
    start: 1.6,
  })
  expect(next.clips.find((c) => c.id === 'b')?.start).toBe(2)
})

vi.mock('@opengencanvas/ui/components/ui/toast-provider', () => ({
  useNotifications: () => ({ info() {}, error() {}, dismiss() {} }),
}))
