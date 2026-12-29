// @vitest-environment jsdom
import { act, createRef, type Ref } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { TransitionControl } from '../components/transitions/transition-control'
import { EditTimeline } from '../components/timeline/edit-timeline'
import { VideoEditorContext, defaultTranslate } from '../video-editor-context'
import { TooltipProvider } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { createSubtitle } from '../utils/subtitles'
import type { VideoEditDocument } from '../types'
let root: Root
let container: HTMLDivElement
let nextFrame: FrameRequestCallback
let resizeViewport: () => void
const onSeek = vi.fn<(time: number) => void>()
const onSkim = vi.fn<(time?: number) => void>()
const loadThumbnails = vi.fn<() => Promise<string[]>>(async () => ['data:image/png;base64,AA=='])
const doc: VideoEditDocument = {
  version: 1,
  clips: [
    {
      id: 'video',
      kind: 'video',
      start: 0,
      in: 0,
      out: 300,
      speed: 1,
      volume: 1,
      muted: false,
      fadeIn: 0,
      fadeOut: 0,
      source: {
        id: 'source',
        url: 'video.mp4',
        label: 'Video',
        kind: 'video',
        duration: 300,
        width: 1920,
        height: 1080,
      },
    },
    ...Array.from({ length: 500 }, (_, index) =>
      createSubtitle(`s${index}`, `Cue ${index}`, index * 0.6, 0.5),
    ),
  ],
}
beforeEach(async () => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        resizeViewport = callback
      }
      observe() {}
      disconnect() {}
    },
  )
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    nextFrame = callback
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', vi.fn())
  container = document.createElement('div')
  root = createRoot(container)
  await renderTimeline()
})

async function renderTimeline(
  time = 0,
  playing = false,
  playbackFrameRef?: Ref<(time: number) => void>,
) {
  await act(async () =>
    root.render(
      <VideoEditorContext.Provider value={{ t: defaultTranslate, services: { loadThumbnails } }}>
        <TooltipProvider>
          <EditTimeline
            doc={doc}
            selected={null}
            time={time}
            disabled={false}
            playing={playing}
            playbackFrameRef={playbackFrameRef}
            zoom={320}
            snapping
            onZoom={vi.fn<() => void>()}
            onSelect={vi.fn<() => void>()}
            onSeek={onSeek}
            onSkim={onSkim}
            onCommit={vi.fn<() => void>()}
          />
        </TooltipProvider>
      </VideoEditorContext.Provider>,
    ),
  )
}
afterEach(async () => {
  await act(async () => root.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})
it('renders only visible clips, thumbnails and ruler ticks, and updates them when scrolling', async () => {
  expect(container.querySelectorAll('.edit-clip').length).toBeLessThan(10)
  expect(container.querySelectorAll('img').length).toBeLessThan(15)
  expect(container.querySelector('[aria-label="Cue 0"]')).not.toBeNull()
  expect(container.querySelector('[aria-label="Cue 250"]')).toBeNull()
  const ruler = container.querySelector('[role="slider"]')!
  expect(ruler.children.length).toBeLessThan(100)
  const scroller = container.querySelector('section')!
  await act(async () => {
    scroller.scrollLeft = 150 * 320
    scroller.dispatchEvent(new Event('scroll'))
  })
  await act(async () => nextFrame(16))
  expect(container.querySelector('[aria-label="Cue 0"]')).toBeNull()
  expect(container.querySelector('[aria-label="Cue 250"]')).not.toBeNull()
  expect(container.querySelectorAll('img').length).toBeLessThan(15)
  expect(loadThumbnails).toHaveBeenCalledTimes(1)
})

it('moves the playhead between state updates and keeps its position until a paused seek', async () => {
  const playbackFrameRef = createRef<(time: number) => void>()
  await renderTimeline(0.9, true, playbackFrameRef)
  const line = container.querySelector<HTMLElement>('.edit-playhead')!
  const badge = container.querySelector<HTMLElement>('[data-playhead-label]')!
  const initialPosition = line.style.transform

  playbackFrameRef.current!(0.95)
  const framePosition = line.style.transform
  expect(framePosition).not.toBe(initialPosition)
  playbackFrameRef.current!(1.01)
  const pausePosition = line.style.transform
  expect(pausePosition).not.toBe(framePosition)
  expect(badge.style.transform).toContain(`${1.01 * 320}px`)
  expect(badge.textContent).toBe('00:01')

  await renderTimeline(0.9, false, playbackFrameRef)
  expect(line.style.transform).toBe(pausePosition)
  await renderTimeline(3, false, playbackFrameRef)
  expect(line.style.transform).toContain('960px')
  expect(badge.textContent).toBe('00:03')
})

it('follows playback at the viewport edge without jumping back across the ruler', async () => {
  const playbackFrameRef = createRef<(time: number) => void>()
  const scroller = container.querySelector('section')!
  Object.defineProperty(scroller, 'clientWidth', { value: 412 })
  await act(async () => resizeViewport())
  await renderTimeline(0, true, playbackFrameRef)

  playbackFrameRef.current!(0.85)
  expect(scroller.scrollLeft).toBe(0)
  playbackFrameRef.current!(0.9)
  expect(scroller.scrollLeft).toBe(8)
  playbackFrameRef.current!(1)
  expect(scroller.scrollLeft).toBe(40)
  playbackFrameRef.current!(1.05)
  expect(scroller.scrollLeft).toBe(56)

  expect(container.querySelector('[aria-label="Cue 3"]')).toBeNull()
  await act(async () => {
    playbackFrameRef.current!(1.25)
    scroller.dispatchEvent(new Event('scroll'))
  })
  await act(async () => nextFrame(16))
  expect(container.querySelector('[aria-label="Cue 3"]')).not.toBeNull()
})

it('scrubs from the playhead line using the ruler origin and commits the release position', async () => {
  const ruler = container.querySelector<HTMLElement>('[role="slider"]')!
  const line = container.querySelector<HTMLElement>('.edit-playhead')!
  vi.spyOn(ruler, 'getBoundingClientRect').mockReturnValue(new DOMRect(88, 0, 96000, 180))
  ruler.setPointerCapture = vi.fn<(id: number) => void>()
  ruler.hasPointerCapture = vi.fn<(id: number) => boolean>(() => true)
  ruler.releasePointerCapture = vi.fn<(id: number) => void>()
  const pointer = (target: HTMLElement, type: string, x: number) =>
    act(async () => {
      const event = new MouseEvent(type, { bubbles: true, clientX: x })
      Object.defineProperty(event, 'pointerId', { value: 1 })
      target.dispatchEvent(event)
    })
  await pointer(line, 'pointerdown', 88)
  expect(ruler.setPointerCapture).toHaveBeenCalledWith(1)
  await pointer(ruler, 'pointermove', 248)
  await act(async () => nextFrame(16))
  expect(onSeek).toHaveBeenLastCalledWith(0.5)
  await pointer(ruler, 'pointerup', 408)
  expect(onSeek).toHaveBeenLastCalledWith(1)
  expect(ruler.releasePointerCapture).toHaveBeenCalledWith(1)
})

it('seeks to the next or previous frame from a fractional playhead position', async () => {
  const move = (key: string) =>
    act(async () => {
      const ruler = container.querySelector('[role="slider"]')!
      ruler.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key }))
    })

  await renderTimeline(1.51887850731383)
  await move('ArrowRight')
  expect(onSeek).toHaveBeenLastCalledWith(46 / 30)
  await renderTimeline(46 / 30)
  expect(container.querySelector('[role="slider"]')?.getAttribute('aria-valuetext')).toBe(
    '00:01:16',
  )
  await move('ArrowLeft')
  expect(onSeek).toHaveBeenLastCalledWith(1.5)
  await move('Home')
  expect(onSeek).toHaveBeenLastCalledWith(0)
})

it('groups crowded junctions and restores individual buttons when zoomed in', async () => {
  const source = doc.clips[0]
  const clips = Array.from({ length: 7 }, (_, i) => ({
    ...source,
    id: String(i),
    start: i * 0.4,
    out: 0.4,
  }))
  const onSeek = vi.fn<(time: number) => void>()
  const onChange = vi.fn<(doc: VideoEditDocument) => void>()
  const renderJunctions = (zoom: number) =>
    act(async () =>
      root.render(
        <TransitionControl
          doc={{ version: 1, clips }}
          zoom={zoom}
          visibleRange={{ start: 0, end: 3 }}
          disabled={false}
          onSeek={onSeek}
          onCommit={onChange}
        />,
      ),
    )
  await renderJunctions(10)
  const buttons = () => container.querySelectorAll<HTMLButtonElement>('[aria-haspopup="dialog"]')
  expect(buttons()).toHaveLength(1)
  expect(buttons()[0].textContent).toBe('6')
  await renderJunctions(100)
  expect(buttons()).toHaveLength(6)
  await act(async () => buttons()[5].click())
  expect(onSeek).toHaveBeenCalledWith(clips[6].start)
  const dissolve = [...document.querySelectorAll('button')].find(
    (button) => button.textContent === 'Cross dissolve',
  )!
  await act(async () => dissolve.click())
  expect(onChange).toHaveBeenCalledExactlyOnceWith({
    version: 1,
    clips: [
      ...clips.slice(0, 6),
      {
        ...clips[6],
        start: clips[6].start,
        transition: {
          from: clips[5].id,
          kind: 'dissolve',
          duration: 0.8,
        },
      },
    ],
  })
})

it('snaps to nearby cuts and keeps scrubbing when held at the right edge', async () => {
  const ruler = container.querySelector<HTMLElement>('[role="slider"]')!
  const viewport = container.querySelector('section')!
  Object.defineProperty(viewport, 'clientWidth', { value: 412 })
  vi.spyOn(ruler, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(92 - viewport.scrollLeft, 0, 96000, 180),
  )
  ruler.setPointerCapture = vi.fn<(id: number) => void>()
  ruler.hasPointerCapture = () => true
  ruler.releasePointerCapture = vi.fn<(id: number) => void>()
  await act(async () => {
    ruler.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 255 }))
  })
  expect(onSeek).toHaveBeenLastCalledWith(0.5)
  await act(async () => {
    ruler.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 412 }))
  })
  await act(async () => nextFrame(16))
  expect(viewport.scrollLeft).toBeGreaterThan(0)
  expect(onSeek.mock.calls.at(-1)![0]).toBeGreaterThan(1)
  await act(async () => {
    ruler.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 412 }))
  })
  expect(ruler.releasePointerCapture).toHaveBeenCalled()
})

it('previews hover immediately without snapping to a cut or repeating the same position', async () => {
  const viewport = container.querySelector('section')!
  const move = () =>
    viewport.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 92 + 157 }))
  await act(async () => {
    move()
    move()
  })
  expect(onSkim).toHaveBeenCalledExactlyOnceWith(157 / 320)
  expect(onSeek).not.toHaveBeenCalled()
  await act(async () => {
    viewport.dispatchEvent(new MouseEvent('pointerout', { bubbles: true }))
  })
  expect(onSkim).toHaveBeenLastCalledWith()
})

it('does not scrub away an active canvas text input when crossing the timeline', async () => {
  const editor = document.createElement('textarea')
  editor.setAttribute('data-edit-preview-text', '')
  document.body.append(editor)
  editor.focus()
  try {
    const tl = container.querySelector('section')!
    await act(async () => {
      tl.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 600 }))
    })
    await act(async () => nextFrame(16))
    expect(onSkim).not.toHaveBeenCalledWith(expect.any(Number))
  } finally {
    editor.remove()
  }
})

vi.mock('@opengencanvas/ui/components/ui/toast-provider', () => ({
  useNotifications: () => ({ info() {}, error() {}, dismiss() {} }),
}))
