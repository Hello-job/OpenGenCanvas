// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EditPreview } from '@/components/video-editor/components/preview/edit-preview'
import { createSubtitle } from '../utils/subtitles'
import type { MediaClip, VideoEditDocument } from '@/components/video-editor/types'

const clip: MediaClip = {
  id: 'v1',
  kind: 'video',
  source: {
    id: 'source',
    url: 'https://media.test/a.mp4',
    label: 'Video',
    kind: 'video',
    duration: 10,
    width: 1920,
    height: 1080,
  },
  start: 0,
  in: 0,
  out: 10,
  speed: 1,
  volume: 1,
  muted: false,
  fadeIn: 0,
  fadeOut: 0,
}
let root: Root
let media: HTMLMediaElement[]
let frameCallbacks: Map<HTMLVideoElement, VideoFrameRequestCallback> | undefined
let images: HTMLImageElement[]
let nextFrame: FrameRequestCallback | undefined
const reports = vi.fn<(time: number) => void>()
const playbackFrames = vi.fn<(time: number) => void>()
const stop = vi.fn<() => void>()
const seeks = vi.fn<(time: number) => void>()
const clearFrame = vi.fn<() => void>()
const clearText = vi.fn<() => void>()
const drawFrame = vi.fn<(frame: HTMLVideoElement, ...coords: number[]) => void>()
const drawText = vi.fn<CanvasRenderingContext2D['fillText']>()
async function render(
  doc: VideoEditDocument,
  playing = true,
  time = 0,
  previewVolume = 1,
  playbackEnd?: number,
  seekRequest?: { time: number },
  scrubbing = false,
) {
  await act(async () =>
    root.render(
      <EditPreview
        doc={doc}
        playing={playing}
        time={time}
        seekRequest={seekRequest}
        scrubbing={scrubbing}
        previewVolume={previewVolume}
        onTime={reports}
        onPlaybackFrame={playbackFrames}
        playbackEnd={playbackEnd}
        onStop={stop}
        onError={vi.fn<() => void>()}
      />,
    ),
  )
}
async function tick(now: number) {
  await act(async () => nextFrame?.(now))
}
function mockAsyncSeek(video: HTMLMediaElement) {
  let requested = video.currentTime
  let seeking = false
  Object.defineProperties(video, {
    currentTime: {
      get: () => requested,
      set: (time: number) => {
        requested = time
        seeking = true
        seeks(time)
      },
    },
    seeking: { get: () => seeking },
  })
  return () => {
    seeking = false
    video.dispatchEvent(new Event('seeked'))
  }
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  reports.mockClear()
  playbackFrames.mockClear()
  stop.mockClear()
  seeks.mockClear()
  clearFrame.mockClear()
  drawFrame.mockReset()
  drawText.mockClear()
  media = []
  frameCallbacks = undefined
  images = []
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    nextFrame = callback
    return 1
  })
  vi.stubGlobal('cancelAnimationFrame', () => {
    nextFrame = undefined
  })
  vi.spyOn(canvas2D, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    return {
      canvas: this,
      filter: 'none',
      clearRect: clearText,
      measureText: (text: string) => ({ width: text.length * 24 }),
      fillRect: clearFrame,
      save: vi.fn<CanvasRenderingContext2D['save']>(),
      restore: vi.fn<CanvasRenderingContext2D['restore']>(),
      fillText: drawText,
      strokeText: vi.fn<CanvasRenderingContext2D['strokeText']>(),
      drawImage: drawFrame,
    } as unknown as CanvasRenderingContext2D
  })
  const createElement = document.createElement.bind(document)
  vi.spyOn(document, 'createElement').mockImplementation((tag, options) => {
    const element = createElement(tag, options)
    if (element instanceof HTMLMediaElement) {
      let currentTime = 0
      let paused = true
      Object.defineProperties(element, {
        readyState: { configurable: true, value: 4 },
        seeking: { configurable: true, value: false },
        ended: { value: false },
        currentTime: {
          configurable: true,
          get: () => currentTime,
          set: (value: number) => {
            seeks(value)
            currentTime = value
          },
        },
        paused: { get: () => paused },
      })
      element.play = vi.fn<() => Promise<void>>(async () => {
        paused = false
      })
      element.pause = vi.fn<() => void>(() => {
        paused = true
      })
      element.load = vi.fn<() => void>()
      if (element instanceof HTMLVideoElement && frameCallbacks) {
        const callbacks = frameCallbacks
        element.requestVideoFrameCallback = (callback) => {
          callbacks.set(element, callback)
          return 1
        }
        element.cancelVideoFrameCallback = () => {
          callbacks.delete(element)
        }
      }
      media.push(element)
    } else if (element instanceof HTMLImageElement) {
      Object.defineProperties(element, {
        complete: { configurable: true, value: true },
        naturalWidth: { value: 1920 },
      })
      images.push(element)
    }
    return element
  })
  root = createRoot(createElement('div'))
})

it('renders only the active picture layers and captions at thumbnail resolution without audio', async () => {
  const doc: VideoEditDocument = {
    version: 1,
    clips: [
      { ...clip, in: 2, speed: 2 },
      { ...clip, id: 'later', start: 4 },
      { ...clip, id: 'pip', overlay: true },
      { ...clip, id: 'hidden', overlay: true },
      { ...clip, id: 'audio', kind: 'audio' },
      createSubtitle('caption', 'Now', 0, 4),
    ],
    tracks: { hidden: { hidden: true } },
  }
  await act(async () =>
    root.render(
      <EditPreview
        thumbnail
        doc={doc}
        playing={false}
        time={1}
        scrubbing
        onTime={reports}
        onStop={stop}
        onError={vi.fn<() => void>()}
      />,
    ),
  )
  expect(media).toHaveLength(2)
  expect(media.map((item) => item.currentTime)).toEqual([4, 1])
  expect(media.every((item) => item.paused)).toBe(true)
  expect(drawFrame).toHaveBeenCalledTimes(2)
  expect(drawText.mock.calls[0][0]).toBe('Now')
  expect(clearFrame).toHaveBeenCalledWith(0, 0, 320, 180)
  expect(reports).not.toHaveBeenCalled()
})

it('applies monitor volume without changing the clip gain or restarting media', async () => {
  const source = { ...clip, volume: 0.8 }
  const doc: VideoEditDocument = { version: 1, clips: [source] }
  await render(doc, true, 0, 0.25)
  await tick(16)
  const [video] = media
  expect(video.volume).toBeCloseTo(0.2)

  await render(doc, true, 0, 0.5)
  await tick(32)
  expect(media).toEqual([video])
  expect(video.volume).toBeCloseTo(0.4)
  expect(source.volume).toBe(0.8)
})

afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
describe('native media preview clock', () => {
  it('plays through a still with audio, then switches to the decoded video clock', async () => {
    const still: MediaClip = {
      ...clip,
      id: 'still',
      out: 1,
      source: {
        ...clip.source,
        kind: 'image',
        url: 'https://media.test/still.png',
      },
    }
    await render({
      version: 1,
      clips: [still, { ...clip, start: 1 }, { ...clip, id: 'audio', kind: 'audio' }],
    })
    await tick(0)
    expect(drawFrame).toHaveBeenCalledWith(images[0], 0, 0, 1920, 1080)
    expect(media[0].play).not.toHaveBeenCalled()
    expect(media[1].play).toHaveBeenCalledTimes(1)

    media[1].currentTime = 0.5
    await tick(500)
    expect(reports).toHaveBeenLastCalledWith(0.5)
    await tick(1000)
    expect(drawFrame).toHaveBeenLastCalledWith(media[0], 0, 0, 1920, 1080)
    expect(media[0].play).toHaveBeenCalledTimes(1)

    media[0].currentTime = 0.3
    await tick(1400)
    expect(reports).toHaveBeenLastCalledWith(1.3)
  })

  it('shows subtitles only during their cue times and respects track visibility', async () => {
    const cue = createSubtitle('subtitle', '你好', 0.5, 0.5)
    const doc: VideoEditDocument = { version: 1, clips: [clip, cue] }
    await render(doc)
    await tick(0)
    expect(drawText).not.toHaveBeenCalled()
    media[0].currentTime = 0.5
    await tick(500)
    expect(drawText.mock.calls.at(-1)?.[0]).toBe('你好')
    drawText.mockClear()
    media[0].currentTime = 1
    await tick(1000)
    expect(drawText).not.toHaveBeenCalled()
    await render({ ...doc, tracks: { subtitles: { hidden: true } } }, false, 0.6)
    await tick(1100)
    expect(drawText).not.toHaveBeenCalled()
  })
  it('follows decoded video time without repeated seeks and limits React updates', async () => {
    await render({ version: 1, clips: [clip] })
    await tick(0)
    for (let i = 1; i <= 60; i++) {
      media[0].currentTime = i / 60
      seeks.mockClear()
      await tick((i * 1000) / 60)
      expect(seeks).not.toHaveBeenCalled()
      expect(playbackFrames).toHaveBeenLastCalledWith(i / 60)
    }
    expect(reports.mock.calls.length).toBeLessThanOrEqual(10)
    expect(reports.mock.calls.at(-1)?.[0]).toBeGreaterThan(0.8)
    expect(media[0].play).toHaveBeenCalledTimes(1)
    expect(media[0].pause).not.toHaveBeenCalled()
  })
  it('does not pause main video because an audio source is buffering', async () => {
    await render({
      version: 1,
      clips: [clip, { ...clip, id: 'audio', kind: 'audio' }],
    })
    Object.defineProperty(media[1], 'readyState', { value: 1 })
    await tick(0)
    media[0].currentTime = 0.5
    await tick(500)
    expect(media[0].play).toHaveBeenCalledTimes(1)
    expect(media[0].pause).not.toHaveBeenCalled()
    expect(reports).toHaveBeenLastCalledWith(0.5)
  })
  it('flushes precise pause time, and seeks only when the user scrubs', async () => {
    const doc = { version: 1 as const, clips: [clip] }
    await render(doc)
    await tick(0)
    media[0].currentTime = 0.12
    await tick(120)
    media[0].currentTime = 0.18
    await tick(180)
    await render(doc, false)
    seeks.mockClear()
    playbackFrames.mockClear()
    await tick(190)
    expect(reports).toHaveBeenLastCalledWith(0.18)
    expect(playbackFrames).not.toHaveBeenCalled()
    expect(seeks).not.toHaveBeenCalled()
    await render(doc, false, 4)
    await tick(200)
    expect(media[0].currentTime).toBe(4)
  })
  it('flushes the pause position even when the preview already reported that frame', async () => {
    const doc = { version: 1 as const, clips: [clip] }
    await render(doc)
    await tick(0)
    media[0].currentTime = 1
    await tick(1000)
    reports.mockClear()

    await render(doc, false)
    expect(reports).toHaveBeenCalledExactlyOnceWith(1)
    expect(media[0].currentTime).toBe(1)
  })
  it('ignores a delayed playback report and still accepts a repeat seek', async () => {
    const doc = { version: 1 as const, clips: [clip] }
    const seekRequest = { time: 0 }
    await render(doc, true, 0, 1, undefined, seekRequest)
    await tick(0)
    media[0].currentTime = 1
    await tick(1000)
    media[0].currentTime = 1.1
    seeks.mockClear()

    await render(doc, true, 0.9, 1, undefined, seekRequest)
    await tick(1100)
    expect(playbackFrames).toHaveBeenLastCalledWith(1.1)
    expect(seeks).not.toHaveBeenCalled()

    await render(doc, true, 0, 1, undefined, { time: 0 })
    await tick(1116)
    expect(seeks).toHaveBeenCalledExactlyOnceWith(0)
  })
  it('stops an audition exactly at its end and lets the paused playhead leave that range', async () => {
    const doc = { version: 1 as const, clips: [clip] }
    await render(doc, true, 1, 1, 2)
    await tick(0)
    media[0].currentTime = 2.15
    await tick(1200)
    expect(reports).toHaveBeenLastCalledWith(2)
    expect(playbackFrames).toHaveBeenLastCalledWith(2)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(media[0].paused).toBe(true)
    expect(media[0].currentTime).toBe(2)
    await render(doc, false, 5, 1, 2)
    await tick(1250)
    expect(media[0].currentTime).toBe(5)
  })
  it('restarts a second audition at its requested time during playback', async () => {
    const doc = { version: 1 as const, clips: [clip] }
    await render(doc, true, 3, 1, 4)
    await tick(0)
    media[0].currentTime = 3.4
    await tick(400)
    await render(doc, true, 1, 1, 2)
    await tick(420)
    expect(media[0].currentTime).toBe(1)
    expect(stop).not.toHaveBeenCalled()
  })
  it('replays from the requested start after reaching the end', async () => {
    const doc = { version: 1 as const, clips: [clip] }
    await render(doc, false, 10)
    await tick(0)
    expect(media[0].currentTime).toBeGreaterThan(9)
    await render(doc, true, 0)
    await tick(20)
    expect(media[0].currentTime).toBe(0)
    expect(media[0].play).toHaveBeenCalledTimes(1)
  })
  it('switches clips at a trimmed boundary and uses speed-adjusted media time', async () => {
    await render({
      version: 1,
      clips: [
        { ...clip, in: 2, out: 4, speed: 2 },
        { ...clip, id: 'v2', start: 1, in: 5, out: 8 },
      ],
    })
    await tick(0)
    expect(media[0].currentTime).toBe(2)
    media[0].currentTime = 4
    await tick(1000)
    expect(media[1].currentTime).toBe(5)
    expect(media[1].play).toHaveBeenCalledTimes(1)
    media[1].currentTime = 5.5
    await tick(1500)
    expect(reports).toHaveBeenLastCalledWith(1.5)
  })
})

describe('preview while dragging', () => {
  it('keeps drawing the same original video when pointer steps alternate around one half-frame', async () => {
    const doc: VideoEditDocument = { version: 1, clips: [clip] }
    await render(doc, false)
    const [video] = media
    Object.defineProperties(video, {
      videoWidth: { value: 1920 },
      videoHeight: { value: 1080 },
    })
    drawFrame.mockClear()
    for (let i = 0; i < 40; i++) {
      const time = 1 + Math.floor(i / 2) / 30 + (i % 2) * 0.009
      await render(doc, false, time, 1, undefined, undefined, true)
      expect(drawFrame.mock.lastCall?.[0]).toBe(video)
      expect(video.currentTime).toBeCloseTo(time, 5)
    }
    expect(drawFrame).toHaveBeenCalledTimes(40)
    expect(media).toHaveLength(1)
    expect(video.src).toBe(clip.source.url)
    expect(stop).not.toHaveBeenCalled()
  })

  it.each([true, false])(
    'keeps the complete picture until the overlay finishes seeking (main video: %s)',
    async (hasMain) => {
      const overlay = { ...clip, id: 'pip', overlay: true, trackId: 'pip' }
      const doc: VideoEditDocument = {
        version: 1,
        clips: hasMain ? [clip, overlay] : [overlay],
      }
      await render(doc, false)
      const finish = mockAsyncSeek(media.at(-1)!)
      clearFrame.mockClear()
      drawFrame.mockClear()
      await render(doc, false, 1, 1, undefined, undefined, true)
      expect(clearFrame).not.toHaveBeenCalled()
      expect(drawFrame).not.toHaveBeenCalled()
      finish()
      expect(clearFrame).toHaveBeenCalledOnce()
      expect(drawFrame.mock.calls.map(([input]) => input)).toEqual(media)
    },
  )

  it.each([true, false])(
    'discards a late frame after reversing direction or releasing the pointer (still moving: %s)',
    async (moving) => {
      const doc: VideoEditDocument = { version: 1, clips: [clip] }
      await render(doc, false, 1)
      const [video] = media
      const finish = mockAsyncSeek(video)
      const presented: number[] = []
      drawFrame.mockImplementation(() => presented.push(video.currentTime))
      await render(doc, false, 4, 1, undefined, undefined, true)
      const target = moving ? 1.02 : 5
      await render(doc, false, target, 1, undefined, undefined, moving)
      finish()
      expect(presented).toEqual([])
      expect(seeks.mock.calls).toEqual([[1], [4], [target]])
      finish()
      expect(presented).toEqual([target])
      expect(drawFrame.mock.lastCall?.[0]).toBe(video)
    },
  )

  it('continues presenting intermediate frames after starting a backward drag far from the playhead', async () => {
    const doc: VideoEditDocument = { version: 1, clips: [clip] }
    await render(doc, false, 0)
    const [video] = media
    const finish = mockAsyncSeek(video)
    const presented: number[] = []
    drawFrame.mockImplementation(() => presented.push(video.currentTime))
    await render(doc, false, 8, 1, undefined, undefined, true)
    await render(doc, false, 7, 1, undefined, undefined, true)
    finish()
    await render(doc, false, 6, 1, undefined, undefined, true)
    finish()
    expect(presented).toEqual([7])
    finish()
    expect(presented).toEqual([7, 6])
  })

  it('keeps the current, recent and nearby video players ready without loading the whole project', async () => {
    const clips = Array.from({ length: 24 }, (_, index) => ({
      ...clip,
      id: String(index),
      start: index * 4,
      out: 4,
      source: { ...clip.source, url: `https://media.test/${index}.mp4` },
    }))
    const doc: VideoEditDocument = { version: 1, clips }
    await render(doc, false)
    const loaded = () => media.filter((video) => video.hasAttribute('src'))
    expect(loaded()).toHaveLength(10)
    const first = loaded().find((video) => video.src === clips[0].source.url)!
    await render(doc, false, 64, 1, undefined, undefined, true)
    expect(loaded()).toHaveLength(10)
    expect(loaded()).toContain(first)
    expect(loaded().map((video) => video.src)).toContain(clips[17].source.url)
    expect(drawFrame.mock.lastCall?.[0].src).toBe(clips[16].source.url)
    await render(doc, false, 0)
    expect(drawFrame.mock.lastCall?.[0]).toBe(first)
  })

  it('keeps the hidden main clock and audible hidden overlays when the video pool is full', async () => {
    const shots = Array.from({ length: 11 }, (_, i) => ({
      ...clip,
      id: String(i),
      start: i * 10,
    }))
    const doc: VideoEditDocument = {
      version: 1,
      clips: [
        ...shots,
        { ...clip, id: 'pip', overlay: true, start: 1 },
        { ...clip, id: 'sound', kind: 'audio' },
      ],
      tracks: { video: { hidden: true }, pip: { hidden: true } },
    }
    await render(doc, false)
    for (const element of media)
      Object.defineProperty(element, 'readyState', {
        get: () => (element.hasAttribute('src') ? 4 : 0),
      })
    await render(doc, true)
    await tick(16)
    expect(media[0].paused).toBe(false)
    expect(media.at(-1)?.paused).toBe(false)
    media[0].currentTime = 1.5
    await tick(200)
    expect(playbackFrames).toHaveBeenLastCalledWith(1.5)
    expect(media.at(-2)?.paused).toBe(false)
    expect(media.at(-2)?.volume).toBe(1)
    expect(drawFrame).not.toHaveBeenCalled()
    await render(doc, false, 100)
    expect(media[10].hasAttribute('src')).toBe(true)
    expect(
      media.filter((m) => m instanceof HTMLVideoElement && m.hasAttribute('src')).length,
    ).toBeLessThanOrEqual(10)
  })

  it('prepares a trimmed cut on its original player without a second decoder', async () => {
    frameCallbacks = new Map()
    const doc: VideoEditDocument = {
      version: 1,
      clips: [
        { ...clip, out: 2 },
        {
          ...clip,
          id: 'second',
          start: 2,
          in: 3,
          source: { ...clip.source, url: 'https://media.test/b.mp4' },
        },
      ],
    }
    await render(doc, false)
    expect(media).toHaveLength(2)
    const [first, next] = media
    expect(next.currentTime).toBe(0)
    await render(doc, false, 1, 1, undefined, undefined, true)
    expect(next.src).toBe('https://media.test/b.mp4')
    expect(next.currentTime).toBe(3)
    expect(next.paused).toBe(true)
    await render(doc, true, 1)
    await tick(10)
    expect(first.paused).toBe(false)
    expect(next.paused).toBe(true)
    expect(media).toHaveLength(2)
  })

  it('holds the last native picture during a stalled seek and catches up without a snapshot', async () => {
    vi.useFakeTimers()
    const doc: VideoEditDocument = {
      version: 1,
      clips: [{ ...clip, in: 2, speed: 2 }],
    }
    await render(doc, false)
    const [video] = media
    const finish = mockAsyncSeek(video)
    const presented: number[] = []
    drawFrame.mockImplementation(() => presented.push(video.currentTime))
    clearFrame.mockClear()
    await render(doc, false, 1, 1, undefined, undefined, true)
    vi.advanceTimersByTime(100)
    await render(doc, false, 1.25, 1, undefined, undefined, true)
    vi.advanceTimersByTime(500)
    expect(images).toHaveLength(0)
    expect(clearFrame).not.toHaveBeenCalled()
    expect(presented).toEqual([])
    finish()
    expect(video.currentTime).toBe(4.5)
    finish()
    expect(presented).toEqual([4, 4.5])
    expect(drawFrame.mock.lastCall?.[0]).toBe(video)
    expect(stop).not.toHaveBeenCalled()
  })

  it('skips audio seeks and redundant paints during hover and syncs on release', async () => {
    const doc: VideoEditDocument = {
      version: 1,
      clips: [clip, { ...clip, kind: 'audio', id: 'sound' }],
    }
    await render(doc, false)
    const [video, audio] = media
    drawFrame.mockClear()
    await render(doc, false, 2, 1, undefined, undefined, true)
    expect(video.currentTime).toBe(2)
    expect(audio.currentTime).toBe(0)
    audio.dispatchEvent(new Event('seeked'))
    video.dispatchEvent(new Event('canplay'))
    expect(drawFrame).toHaveBeenCalledOnce()
    await render(doc, false, 2, 1, undefined, { time: 2 })
    expect(audio.currentTime).toBe(2)
    expect(reports).not.toHaveBeenCalled()
  })

  it('uses precise trimmed source time throughout a fast move and release', async () => {
    const doc: VideoEditDocument = {
      version: 1,
      clips: [{ ...clip, in: 2, speed: 2 }],
    }
    frameCallbacks = new Map()
    await render(doc, false)
    const [video] = media
    expect(media).toHaveLength(1)
    drawFrame.mockClear()
    await render(doc, false, 1.01, 1, undefined, undefined, true)
    expect(video.currentTime).toBeCloseTo(4.02)
    expect(drawFrame).toHaveBeenLastCalledWith(video, 0, 0, 1920, 1080)
    await render(doc, false, 1.01, 1, undefined, { time: 1.01 })
    expect(video.currentTime).toBeCloseTo(4.02)
    expect(drawFrame).toHaveBeenLastCalledWith(video, 0, 0, 1920, 1080)
    await render({ version: 1, clips: [] }, false)
    expect(frameCallbacks.size).toBe(0)
    expect(video.paused).toBe(true)
    expect(video.hasAttribute('src')).toBe(false)
  })

  it('keeps frames within their clip and trim range and seeks exactly for fine moves', async () => {
    const second = { ...clip, id: 'v2', start: 10 }
    const doc: VideoEditDocument = { version: 1, clips: [clip, second] }
    await render(doc, false)
    const [first, next] = media
    Object.defineProperties(first, {
      videoWidth: { value: 1920 },
      videoHeight: { value: 1080 },
    })
    await render(doc, false, 1, 1, undefined, undefined, true)
    await render(doc, false, 11, 1, undefined, undefined, true)
    expect(drawFrame.mock.lastCall?.[0]).toBe(next)
    const trimmed = { ...doc, clips: [{ ...clip, in: 1.02 }, second] }
    await render(trimmed, false, 0, 1, undefined, undefined, true)
    expect(drawFrame.mock.lastCall?.[0]).toBe(first)
    expect(first.currentTime).toBe(1.02)
    await render(trimmed, false, 0.01, 1, undefined, undefined, true)
    expect(drawFrame.mock.lastCall?.[0]).toBe(first)
    expect(first.currentTime).toBeCloseTo(1.03)
  })

  it('does not feed paused scrub positions back into the controlled playhead', async () => {
    const doc = { version: 1 as const, clips: [clip] }
    await render(doc, false)
    await tick(0)
    for (let index = 1; index <= 10; index++) {
      await render(doc, false, index / 10)
      await tick(index * 16)
    }
    expect(reports).not.toHaveBeenCalled()
    expect(media[0].currentTime).toBe(1)
    await render(doc, true, 1)
    await tick(200)
    media[0].currentTime = 1.04
    await tick(216)
    await render(doc, false, reports.mock.calls.at(-1)?.[0] ?? 1)
    await tick(232)
    expect(reports).toHaveBeenLastCalledWith(1.04)
  })
  it('retains the decoded frame while scrubbing through an unready video', async () => {
    const doc = { version: 1 as const, clips: [clip] }
    await render(doc, false)
    await tick(0)
    clearFrame.mockClear()
    drawFrame.mockClear()
    Object.defineProperty(media[0], 'readyState', { value: 1 })
    Object.defineProperty(media[0], 'seeking', { value: true })
    await render(doc, false, 4)
    await tick(16)
    await render(doc, false, 6)
    await tick(32)
    expect(clearFrame).not.toHaveBeenCalled()
    expect(drawFrame).not.toHaveBeenCalled()
    Object.defineProperty(media[0], 'readyState', { value: 4 })
    Object.defineProperty(media[0], 'seeking', { value: false })
    media[0].dispatchEvent(new Event('seeked'))
    await tick(48)
    expect(media[0].currentTime).toBe(6)
    expect(drawFrame).toHaveBeenCalled()
  })
  it('presents each completed seek during a scrub before requesting the latest position', async () => {
    const doc: VideoEditDocument = { version: 1, clips: [clip] }
    await render(doc, false)
    const video = media[0]
    const finishSeek = mockAsyncSeek(video)
    const presented: number[] = []
    drawFrame.mockImplementation(() => presented.push(video.currentTime))

    await render(doc, false, 1)
    await render(doc, false, 2)
    await render(doc, false, 3)
    finishSeek()
    expect(presented).toEqual([1])
    expect(seeks.mock.calls).toEqual([[1], [3]])

    await render(doc, false, 4)
    finishSeek()
    expect(presented).toEqual([1, 3])
    expect(seeks.mock.calls).toEqual([[1], [3], [4]])

    finishSeek()
    expect(presented).toEqual([1, 3, 4])
  })
  it('does not clear a valid frame while dragging across a buffering clip boundary', async () => {
    const doc = {
      version: 1 as const,
      clips: [clip, { ...clip, id: 'v2', start: 10 }],
    }
    await render(doc, false, 2)
    await tick(0)
    clearFrame.mockClear()
    Object.defineProperty(media[1], 'readyState', { value: 1 })
    await render(doc, false, 12)
    await tick(16)
    expect(clearFrame).not.toHaveBeenCalled()
    Object.defineProperty(media[1], 'readyState', { value: 4 })
    media[1].dispatchEvent(new Event('loadeddata'))
    await tick(32)
    expect(drawFrame).toHaveBeenLastCalledWith(media[1], 0, 0, 1920, 1080)
  })
  it('reuses decoded media elements when clips are reordered', async () => {
    const second = { ...clip, id: 'v2', start: 10 }
    await render({ version: 1, clips: [clip, second] }, false)
    await tick(0)
    const originals = [...media]
    await render(
      {
        version: 1,
        clips: [
          { ...second, start: 0 },
          { ...clip, start: 10 },
        ],
      },
      false,
    )
    await tick(16)
    expect(media).toHaveLength(2)
    expect(originals[0].load).not.toHaveBeenCalled()
    expect(drawFrame).toHaveBeenLastCalledWith(originals[1], 0, 0, 1920, 1080)
  })
})

describe('centered transition preview', () => {
  const right: MediaClip = {
    ...clip,
    id: 'v2',
    start: 10,
    in: 2,
    speed: 2,
    transition: { from: clip.id, kind: 'white', duration: 1 },
  }
  const doc: VideoEditDocument = { version: 1, clips: [clip, right] }

  it('composes simultaneous same-track cuts independently and holds each out-of-range video', async () => {
    const top: MediaClip = {
      ...clip,
      id: 'top',
      overlay: true,
      trackId: 'pip',
      opacity: 0.5,
    }
    const next: MediaClip = {
      ...right,
      id: 'next',
      overlay: true,
      trackId: 'pip',
      opacity: 0.5,
      transition: { from: top.id, kind: 'dissolve', duration: 2 },
    }
    const layered: VideoEditDocument = {
      version: 1,
      clips: [clip, top, right, next],
    }
    const opacity: number[] = []
    drawFrame.mockImplementation(function (
      this: CanvasRenderingContext2D,
      source: CanvasImageSource,
    ) {
      if (source === media[1] || source === media[3]) opacity.push(this.globalAlpha)
    })
    await render(layered, false, 9.75)
    await tick(0)
    expect(media.map((item) => item.volume)).toEqual([1, 1, 0, 0])
    expect(opacity).toEqual([0.5, 0.5])
    expect(
      drawFrame.mock.calls.map(([item]) => media.indexOf(item)).filter((i) => i !== -1),
    ).toEqual([0, 2, 1, 3])
    await render(layered, false, 10.25)
    await tick(16)
    expect(media.map((item) => item.volume)).toEqual([0, 0, 1, 1])
    expect(media[1].currentTime).toBeCloseTo(9.999, 4)
    expect(media[3].currentTime).toBe(2.5)
    drawFrame.mockClear()
    await render({ ...layered, tracks: { pip: { hidden: true } } }, false, 10.25)
    await tick(32)
    expect(
      drawFrame.mock.calls.map(([item]) => media.indexOf(item)).filter((i) => i !== -1),
    ).toEqual([0, 2])
  })
  it('retries display-only transition media without CORS and reports a second failure', async () => {
    await render(doc, false, 9.75)
    expect(media[1].crossOrigin).toBe('anonymous')
    media[1].dispatchEvent(new Event('error'))
    expect(media[1].crossOrigin).toBeNull()
    expect(stop).not.toHaveBeenCalled()
    await tick(0)
    expect(drawFrame).toHaveBeenCalledWith(media[1], 0, 0, 1920, 1080)
    media[1].dispatchEvent(new Event('error'))
    expect(stop).toHaveBeenCalledTimes(1)
  })
  it('holds and silences only the out-of-range side, switching clocks at the cut', async () => {
    await render(doc, true, 9.75)
    await tick(0)
    expect(media.map((item) => item.volume)).toEqual([1, 0])
    expect(media.map((item) => item.paused)).toEqual([false, true])
    expect(media[1].currentTime).toBe(2)
    expect(drawFrame).toHaveBeenCalledWith(media[0], 0, 0, 1920, 1080)
    expect(drawFrame).toHaveBeenCalledWith(media[1], 0, 0, 1920, 1080)
    expect(clearFrame).toHaveBeenCalledWith(0, 0, 1920, 1080)
    media[0].currentTime = 10
    await tick(250)
    expect(media.map((item) => item.volume)).toEqual([0, 1])
    expect(media.map((item) => item.paused)).toEqual([true, false])
    expect(media[0].currentTime).toBeCloseTo(9.999, 4)
    media[1].currentTime = 2.5
    await tick(500)
    expect(reports).toHaveBeenLastCalledWith(10.25)
  })

  it('seeks both sides when scrubbing backwards and stops blending outside the range', async () => {
    await render(doc, false, 10.25)
    await tick(0)
    expect(media[0].currentTime).toBeCloseTo(9.999, 4)
    expect(media[1].currentTime).toBe(2.5)
    await render(doc, false, 9.75)
    await tick(16)
    expect(media[0].currentTime).toBe(9.75)
    expect(media[1].currentTime).toBe(2)
    drawFrame.mockClear()
    await render(doc, false, 10.5)
    await tick(32)
    expect(drawFrame).toHaveBeenCalledExactlyOnceWith(media[1], 0, 0, 1920, 1080)
  })

  it('presents a transition at one scrub position before seeking both sides to the next', async () => {
    await render(doc, false, 9.75)
    const [before, after] = media
    const finishBefore = mockAsyncSeek(before)
    const finishAfter = mockAsyncSeek(after)
    const presented: number[] = []
    drawFrame.mockImplementation((source) => {
      if (source === before || source === after) presented.push(source.currentTime)
    })

    await render(doc, false, 10.25)
    await render(doc, false, 9.625)
    finishBefore()
    expect(presented).toEqual([])
    expect(before.currentTime).toBeCloseTo(9.999)

    finishAfter()
    expect(presented).toEqual([9.999, 2.5])
    expect(before.currentTime).toBe(9.625)
    expect(after.currentTime).toBe(2)

    finishAfter()
    finishBefore()
    expect(presented).toEqual([9.999, 2.5, 9.625, 2])
  })
})

it('boosts playback above unity through Web Audio and closes the graph when the source changes', async () => {
  const gain = { gain: { value: 0 }, connect: vi.fn<() => void>(), disconnect: vi.fn<() => void>() }
  const source = { connect: vi.fn<() => void>(), disconnect: vi.fn<() => void>() }
  const close = vi.fn<() => void>()
  vi.stubGlobal(
    'AudioContext',
    class {
      state = 'running'
      destination = {}
      createMediaElementSource = () => source
      createGain = () => gain
      close = close
    },
  )
  await render({ version: 1, clips: [{ ...clip, volume: 10 }] })
  await tick(0)
  expect(media[0].crossOrigin).toBe('anonymous')
  expect(gain.gain.value).toBe(5)
  await render({ version: 1, clips: [{ ...clip, volume: 10 }] }, true, 0, 0.2)
  await tick(10)
  expect(gain.gain.value).toBeCloseTo(1)
  await render({ version: 1, clips: [] })
  expect(close).toHaveBeenCalled()
})

it('reuses the paused graded frame while typing and invalidates it when the grade or time changes', async () => {
  const title = createSubtitle('t', 'Before', 0, 3)
  const grade = {
    id: 'g',
    trackId: 'g',
    start: 0,
    duration: 3,
    colorAdjustment: { exposure: 0, contrast: 0, saturation: 0 },
  }
  const doc: VideoEditDocument = {
    version: 1,
    clips: [clip, title],
    colorClips: [grade],
  }
  await render(doc, false, 0)
  await tick(0)
  drawFrame.mockClear()
  drawText.mockClear()
  const edited = { ...doc, clips: [clip, { ...title, text: 'After' }] }
  await render(edited, false, 0)
  await tick(16)
  expect(drawText.mock.calls.at(-1)?.[0]).toBe('After')
  expect(drawFrame.mock.calls.some(([source]) => source === media[0])).toBe(false)
  const changed = {
    ...edited,
    colorClips: [{ ...grade, colorAdjustment: { ...grade.colorAdjustment, contrast: 10 } }],
  }
  await render(changed, false, 0)
  await tick(32)
  expect(drawFrame.mock.calls.some(([source]) => source === media[0])).toBe(true)
  drawFrame.mockClear()
  await render(changed, false, 1)
  await tick(48)
  expect(drawFrame.mock.calls.some(([source]) => source === media[0])).toBe(true)
})

it('repaints edited text and removes old text even while the video is seeking', async () => {
  const title = createSubtitle('t', 'Old', 0, 3)
  await render({ version: 1, clips: [clip, title] }, false, 0)
  await tick(0)
  Object.defineProperty(media[0], 'seeking', { value: true })
  drawFrame.mockClear()
  drawText.mockClear()
  await render(
    {
      version: 1,
      clips: [clip, { ...title, text: 'New', color: '#d43535', x: 0.3 }],
    },
    false,
    1,
  )
  await tick(16)
  expect(drawText.mock.calls.at(-1)?.[0]).toBe('New')
  expect(drawFrame).not.toHaveBeenCalled()
  const layer = drawText.mock.contexts.at(-1) as CanvasRenderingContext2D
  expect(layer.fillStyle).toBe('#d43535')
  drawText.mockClear()
  clearText.mockClear()
  await render({ version: 1, clips: [clip, title] }, false, 4)
  await tick(32)
  expect(layer.clearRect).toHaveBeenCalled()
  expect(drawText).not.toHaveBeenCalled()
})

it("accepts the decoder's first available frame at 41 ms instead of repeatedly seeking zero", async () => {
  const doc: VideoEditDocument = { version: 1, clips: [clip] }
  await render(doc, false, 0)
  const video = media[0]
  let decoded = 0.041
  Object.defineProperty(video, 'currentTime', {
    configurable: true,
    get: () => decoded,
    set: (target: number) => {
      seeks(target)
      decoded = Math.max(0.041, target)
      Object.defineProperty(video, 'seeking', {
        configurable: true,
        value: true,
      })
    },
  })
  seeks.mockClear()
  drawFrame.mockClear()
  video.dispatchEvent(new Event('loadeddata'))
  Object.defineProperty(video, 'seeking', { configurable: true, value: false })
  video.dispatchEvent(new Event('seeked'))
  expect(seeks).toHaveBeenCalledTimes(1)
  expect(drawFrame).toHaveBeenCalledWith(video, 0, 0, 1920, 1080)
  await render(doc, false, 1)
  expect(seeks).toHaveBeenLastCalledWith(1)
})

it('resets the display-only bitmap once before grading newly readable media', async () => {
  const doc: VideoEditDocument = { version: 1, clips: [clip] }
  await render(doc, false, 0)
  const canvas = (drawFrame.mock.contexts.at(-1) as CanvasRenderingContext2D).canvas
  const reset = vi.spyOn(canvas, 'width', 'set')
  const graded = (contrast: number): VideoEditDocument => ({
    ...doc,
    colorClips: [
      {
        id: 'g',
        trackId: 'g',
        start: 0,
        duration: 3,
        colorAdjustment: { exposure: 0, contrast, saturation: 0 },
      },
    ],
  })
  await render(graded(10), false, 0)
  expect(media.at(-1)?.crossOrigin).toBe('anonymous')
  expect(reset).toHaveBeenCalledTimes(1)
  await render(graded(20), false, 1)
  expect(reset).toHaveBeenCalledTimes(1)
  await render(doc, false, 1)
  await render(graded(30), false, 1)
  expect(reset).toHaveBeenCalledTimes(2)
})

it('preserves the original drawing order of overlapping legacy captions until reordered', async () => {
  const a = { ...createSubtitle('a', 'A', 0, 2), trackId: 'a' }
  const b = { ...createSubtitle('b', 'B', 0, 2), trackId: 'b' }
  const doc: VideoEditDocument = { version: 1, clips: [clip, a, b] }
  await render(doc, false)
  expect(drawText.mock.calls.map(([text]) => text)).toEqual(['A', 'B'])
  drawText.mockClear()
  await render({ ...doc, trackOrder: ['a', 'b', 'video'] }, false)
  expect(drawText.mock.calls.map(([text]) => text)).toEqual(['B', 'A'])
})

it('draws a title between the main picture and the overlay, then raises it without reloading media', async () => {
  const title = createSubtitle('title', 'Between', 0, 2)
  const pip = {
    ...clip,
    id: 'pip',
    overlay: true,
    source: {
      ...clip.source,
      id: 'overlay',
      url: 'https://media.test/pip.mp4',
    },
  }
  const doc: VideoEditDocument = {
    version: 1,
    clips: [clip, pip, title],
    trackOrder: ['pip', 'subtitles', 'video'],
  }
  await render(doc, false, 0)
  const draws = drawFrame.mock.invocationCallOrder
  expect(drawText.mock.invocationCallOrder[0]).toBeGreaterThan(draws[0])
  expect(drawText.mock.invocationCallOrder[0]).toBeLessThan(draws[1])
  const original = [...media]
  await render({ ...doc, trackOrder: ['subtitles', 'pip', 'video'] }, false, 0)
  expect(media).toEqual(original)
  expect(drawText.mock.calls.at(-1)?.[0]).toBe('Between')
})

// Select the 2D overload, independent of the WebGPU ambient declarations.
const canvas2D: { getContext: (context: '2d') => CanvasRenderingContext2D | null } =
  HTMLCanvasElement.prototype
