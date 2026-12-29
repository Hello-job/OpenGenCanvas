// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { AudioClipWaveform } from '../components/timeline/audio-clip-waveform'
import { EditTimeline } from '../components/timeline/edit-timeline'
import { TimelineClip } from '../components/timeline/timeline-clip'
import { defaultTranslate, VideoEditorContext } from '../video-editor-context'
import type { MediaClip, VideoEditDocument } from '../types'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('aligns a continuous mirrored waveform with trimmed audio and reuses it as the playhead moves', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'clientWidth', 'get').mockReturnValue(10)
  vi.spyOn(HTMLCanvasElement.prototype, 'clientHeight', 'get').mockReturnValue(40)
  const lineTo = vi.fn<CanvasRenderingContext2D['lineTo']>()
  vi.spyOn(canvas2D, 'getContext').mockReturnValue({
    setTransform: vi.fn<CanvasRenderingContext2D['setTransform']>(),
    clearRect: vi.fn<CanvasRenderingContext2D['clearRect']>(),
    beginPath: vi.fn<CanvasRenderingContext2D['beginPath']>(),
    moveTo: vi.fn<CanvasRenderingContext2D['moveTo']>(),
    lineTo,
    roundRect: vi.fn<CanvasRenderingContext2D['roundRect']>(),
    fill: vi.fn<CanvasRenderingContext2D['fill']>(),
  } as unknown as CanvasRenderingContext2D)
  const loadWaveform = vi.fn<() => Promise<number[]>>(async () => [1, 1, 0.25, 0.5, 0.75, 1, 0, 0])
  const clip: MediaClip = {
    id: 'a',
    kind: 'audio',
    source: {
      id: 'sound',
      kind: 'audio',
      url: 'sound.wav',
      duration: 8,
      width: 0,
      height: 0,
      label: 'Sound',
    },
    start: 0,
    in: 2,
    out: 6,
    speed: 2,
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
  }
  const host = document.createElement('div')
  const root = createRoot(host)
  const render = (playhead: number) =>
    act(async () =>
      root.render(
        <VideoEditorContext.Provider value={{ t: defaultTranslate, services: { loadWaveform } }}>
          <AudioClipWaveform
            clip={clip}
            width={20}
            visibleFrom={10}
            visibleTo={20}
            playhead={playhead}
          />
        </VideoEditorContext.Provider>,
      ),
    )
  try {
    await render(15)
    // 只显示裁剪后的右半段。每像素一个采样点，上下轮廓沿中线镜像。
    expect(lineTo.mock.calls.slice(0, 10).map(([x]) => x)).toEqual(
      Array.from({ length: 10 }, (_, i) => i + 0.5),
    )
    expect(lineTo.mock.calls[2]).toEqual([2.5, 8])
    expect(lineTo.mock.calls[7]).toEqual([7.5, 4])
    expect(lineTo).toHaveBeenCalledWith(2.5, 32)
    expect(lineTo).toHaveBeenCalledWith(7.5, 36)
    expect(host.querySelectorAll('canvas')).toHaveLength(2)
    lineTo.mockClear()
    await render(18)
    expect(loadWaveform).toHaveBeenCalledTimes(1)
    expect(lineTo).not.toHaveBeenCalled()
  } finally {
    await act(async () => root.unmount())
  }
})

it('keeps silence and peaks distinct in a 16px original-sound strip', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'clientWidth', 'get').mockReturnValue(3)
  vi.spyOn(HTMLCanvasElement.prototype, 'clientHeight', 'get').mockReturnValue(16)
  const lineTo = vi.fn<CanvasRenderingContext2D['lineTo']>()
  vi.spyOn(canvas2D, 'getContext').mockReturnValue({
    setTransform: vi.fn<CanvasRenderingContext2D['setTransform']>(),
    clearRect: vi.fn<CanvasRenderingContext2D['clearRect']>(),
    beginPath: vi.fn<CanvasRenderingContext2D['beginPath']>(),
    moveTo: vi.fn<CanvasRenderingContext2D['moveTo']>(),
    lineTo,
    roundRect: vi.fn<CanvasRenderingContext2D['roundRect']>(),
    fill: vi.fn<CanvasRenderingContext2D['fill']>(),
  } as unknown as CanvasRenderingContext2D)
  const clip: MediaClip = {
    id: 'v',
    kind: 'video',
    source: {
      id: 'v',
      url: 'v.mp4',
      kind: 'video',
      duration: 3,
      width: 320,
      height: 180,
      label: 'v',
    },
    start: 0,
    in: 0,
    out: 3,
    speed: 1,
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
  }
  const root = createRoot(document.createElement('div'))
  const render = (samples: number[], volume: number) =>
    act(async () =>
      root.render(
        <VideoEditorContext.Provider
          value={{
            t: defaultTranslate,
            services: { loadWaveform: async () => samples },
          }}
        >
          <AudioClipWaveform
            clip={{ ...clip, volume }}
            width={3}
            visibleFrom={0}
            visibleTo={3}
            playhead={0}
          />
        </VideoEditorContext.Provider>,
      ),
    )
  try {
    await render([0, 0, 0.5, 0, 0, 1], 1)
    expect(lineTo.mock.calls.slice(0, 3)).toEqual([
      [0.5, 7.5],
      [1.5, 5.5],
      [2.5, 3],
    ])
    expect(lineTo).toHaveBeenCalledWith(2.5, 13)

    // 每个像素都含有满幅峰值，调高增益后主体仍应体现持续发声时间。
    lineTo.mockClear()
    await render([1, 0, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1], 3)
    const upper = (x: number) =>
      lineTo.mock.calls.filter(([at, y]) => at === x && y < 8).map(([, y]) => y)
    expect(upper(0.5)).toContain(3)
    expect(Math.max(...upper(0.5))).toBeGreaterThan(Math.max(...upper(1.5)))
    expect(Math.max(...upper(1.5))).toBeGreaterThan(Math.max(...upper(2.5)))
  } finally {
    await act(async () => root.unmount())
  }
})

it('keeps a color with the audio track across reordering and uses the destination color on drop', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const audio = (id: string, trackId: string, start = 0): MediaClip => ({
    id,
    trackId,
    kind: 'audio',
    source: {
      id,
      url: id + '.wav',
      kind: 'audio',
      duration: 2,
      width: 0,
      height: 0,
      label: id + '.wav',
    },
    start,
    in: 0,
    out: 2,
    speed: 1,
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
  })
  const host = document.createElement('div')
  const root = createRoot(host)
  const render = (clips: MediaClip[], trackOrder?: string[]) =>
    act(async () =>
      root.render(
        <TooltipProvider>
          <EditTimeline
            doc={{ version: 1, clips, trackOrder }}
            selected="a"
            time={0}
            disabled={false}
            playing={false}
            zoom={40}
            snapping={false}
            onZoom={vi.fn<() => void>()}
            onSelect={vi.fn<() => void>()}
            onSeek={vi.fn<(time: number) => void>()}
            onCommit={vi.fn<() => void>()}
          />
        </TooltipProvider>,
      ),
    )
  const color = (id: string) =>
    Array.from(host.querySelector(`[data-edit-clip="${id}"]`)!.classList).find((c) =>
      c.startsWith('edit-clip-audio-'),
    )
  const clips = [audio('a', 'one'), audio('b', 'two'), audio('c', 'three'), audio('d', 'one', 3)]
  try {
    await render(clips)
    const first = ['a', 'b', 'c'].map(color)
    expect(first).toEqual(['edit-clip-audio-mint', 'edit-clip-audio-blue', 'edit-clip-audio-peach'])
    expect(color('d')).toBe(first[0])
    await render(clips, ['video', 'three', 'two', 'one'])
    expect(['a', 'b', 'c'].map(color)).toEqual(first)
    await render([clips[2], clips[1], audio('d', 'two', 3)])
    expect(color('d')).toBe(first[1])
    expect(color('c')).toBe(first[2])
  } finally {
    await act(async () => root.unmount())
  }
})

it('shows the waveform and audio controls only on the separated track until the original audio is restored', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  vi.spyOn(canvas2D, 'getContext').mockReturnValue(null)
  const video: MediaClip = {
    id: 'video',
    kind: 'video',
    source: {
      id: 'source',
      kind: 'video',
      url: 'video.mp4',
      duration: 5,
      width: 1920,
      height: 1080,
      label: 'Video',
    },
    start: 0,
    in: 0,
    out: 5,
    speed: 1,
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
  }
  const separated: MediaClip = {
    ...video,
    id: 'audio',
    kind: 'audio',
    audioSeparatedFrom: video.id,
  }
  const loadWaveform = async () => [0.5, 1, 0.75]
  const host = document.createElement('div')
  const root = createRoot(host)
  const render = (clips: MediaClip[]) =>
    act(async () =>
      root.render(
        <TooltipProvider>
          <VideoEditorContext.Provider value={{ t: defaultTranslate, services: { loadWaveform } }}>
            {clips.map((clip) => (
              <TimelineClip
                key={clip.id}
                clip={clip}
                doc={{ version: 1, clips }}
                selected={false}
                time={0}
                disabled={false}
                zoom={80}
                snapping={false}
                onDrag={vi.fn<() => void>()}
                onSelect={vi.fn<() => void>()}
                onCommit={vi.fn<() => void>()}
              />
            ))}
          </VideoEditorContext.Provider>
        </TooltipProvider>,
      ),
    )
  const waveform = (id: string) => host.querySelector(`[data-edit-clip="${id}"] canvas`)
  const gain = (id: string) =>
    host.querySelector(`[data-edit-clip="${id}"] [role="slider"][aria-orientation="vertical"]`)
  try {
    await render([video])
    expect(waveform(video.id)).not.toBeNull()
    expect(gain(video.id)).not.toBeNull()

    await render([{ ...video, muted: true }, separated])
    expect(waveform(video.id)).toBeNull()
    expect(gain(video.id)).toBeNull()
    expect(waveform(separated.id)).not.toBeNull()
    expect(gain(separated.id)).not.toBeNull()

    await render([video, separated])
    expect(waveform(video.id)).not.toBeNull()
    expect(gain(video.id)).not.toBeNull()
    expect(waveform(separated.id)).not.toBeNull()
  } finally {
    await act(async () => root.unmount())
  }
})

it('previews a fade drag, commits once on release and supports keyboard gain with an independent undo step', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const { TimelineAudioControls } = await import('../components/timeline/timeline-audio-controls')
  const clip: MediaClip = {
    id: 'audio',
    kind: 'audio',
    start: 0,
    in: 0,
    out: 2,
    speed: 1,
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0.5,
    source: {
      id: 's',
      url: 'a.wav',
      label: 'A',
      kind: 'audio',
      duration: 2,
      width: 0,
      height: 0,
    },
  }
  const host = document.createElement('div')
  const root = createRoot(host)
  const onDraft = vi.fn<() => void>(),
    onCommit = vi.fn<() => void>()
  try {
    await act(async () =>
      root.render(
        <TooltipProvider>
          <TimelineAudioControls
            clip={clip}
            width={200}
            moveClip={{
              select: vi.fn<() => void>(),
              start: vi.fn<() => void>(),
              preview: vi.fn<() => void>(),
              finish: vi.fn<() => void>(),
              cancel: vi.fn<() => void>(),
            }}
            onDraft={onDraft}
            onCommit={onCommit}
          />
        </TooltipProvider>,
      ),
    )
    const [gain, fade] = host.querySelectorAll<HTMLElement>('[role="slider"]')
    vi.spyOn(fade.parentElement!, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 200, 40),
    )
    const pointer = async (type: string, x: number) =>
      act(async () => {
        fade.dispatchEvent(
          Object.assign(new MouseEvent(type, { clientX: x, bubbles: true }), {
            pointerId: 7,
          }),
        )
      })
    await pointer('pointerdown', 10)
    await pointer('pointermove', 110)
    expect(onDraft).toHaveBeenLastCalledWith(expect.objectContaining({ fadeIn: 1 }))
    expect(onCommit).not.toHaveBeenCalled()
    await pointer('pointerup', 210)
    expect(onCommit).toHaveBeenCalledOnce()
    expect(onCommit).toHaveBeenCalledWith(expect.objectContaining({ fadeIn: 1.5 }))
    await act(async () => {
      gain.dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true }))
    })
    expect(onCommit).toHaveBeenLastCalledWith(expect.objectContaining({ volume: 10 }))
  } finally {
    await act(async () => root.unmount())
  }
})

it('moves an audio clip from its waveform or gain line and keeps vertical gain adjustment', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const audio: MediaClip = {
    id: 'audio',
    kind: 'audio',
    start: 1,
    in: 0,
    out: 2,
    speed: 1,
    volume: 1,
    muted: false,
    fadeIn: 0,
    fadeOut: 0,
    source: {
      id: 'sound',
      kind: 'audio',
      label: 'Sound',
      url: 'sound.wav',
      duration: 2,
      width: 0,
      height: 0,
    },
  }
  const doc: VideoEditDocument = {
    version: 1,
    clips: [audio, { ...audio, id: 'later', start: 6 }],
  }
  const onSelect = vi.fn<() => void>()
  const host = document.createElement('div')
  const root = createRoot(host)
  const onCommit = vi.fn<(doc: VideoEditDocument) => void>()
  const pointer = (target: HTMLElement, type: string, x: number, y: number) =>
    act(async () => {
      target.dispatchEvent(
        Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }), {
          pointerId: 1,
        }),
      )
    })
  try {
    await act(async () =>
      root.render(
        <TooltipProvider>
          <EditTimeline
            doc={doc}
            selected={audio.id}
            time={0}
            disabled={false}
            playing={false}
            zoom={80}
            snapping={false}
            onZoom={vi.fn<() => void>()}
            onSelect={onSelect}
            onSeek={vi.fn<(time: number) => void>()}
            onCommit={onCommit}
          />
        </TooltipProvider>,
      ),
    )
    const rect = (selector: string, bounds: DOMRect) =>
      vi.spyOn(host.querySelector(selector)!, 'getBoundingClientRect').mockReturnValue(bounds)
    rect('[data-edit-timeline]', new DOMRect(0, 0, 800, 200))
    rect('[data-edit-track="video"]', new DOMRect(92, 26, 708, 64))
    rect('[data-edit-track="audio"]', new DOMRect(92, 98, 708, 40))
    rect('[data-edit-track="later"]', new DOMRect(92, 146, 708, 40))
    const waveform = host.querySelector<HTMLElement>('[data-edit-clip="audio"] .edit-clip-content')!
    const gain = host.querySelector<HTMLElement>(
      '[data-edit-clip="audio"] [aria-orientation="vertical"]',
    )!
    vi.spyOn(gain.parentElement!, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(172, 98, 160, 40),
    )
    for (const element of [waveform, gain]) {
      element.setPointerCapture = vi.fn<(id: number) => void>()
      element.hasPointerCapture = vi.fn<(id: number) => boolean>(() => true)
      element.releasePointerCapture = vi.fn<(id: number) => void>()
    }

    await pointer(gain, 'pointerdown', 240, 126)
    await pointer(gain, 'pointerup', 241, 126)
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(audio.id)
    expect(onCommit).not.toHaveBeenCalled()
    await pointer(gain, 'pointerdown', 240, 126)
    await pointer(gain, 'pointermove', 260, 126)
    expect(onCommit).not.toHaveBeenCalled()
    await pointer(gain, 'pointerup', 280, 126)
    expect(onCommit).toHaveBeenCalledExactlyOnceWith({
      ...doc,
      clips: [{ ...audio, start: 1.5 }, doc.clips[1]],
    })

    onCommit.mockClear()
    await pointer(waveform, 'pointerdown', 240, 104)
    await pointer(waveform, 'pointerup', 280, 89)
    expect(onCommit).toHaveBeenCalledExactlyOnceWith({
      ...doc,
      clips: [{ ...audio, start: 1.5 }, doc.clips[1]],
    })

    onCommit.mockClear()
    await pointer(waveform, 'pointerdown', 240, 104)
    await pointer(waveform, 'pointerup', 280, 155)
    expect(onCommit).toHaveBeenCalledExactlyOnceWith({
      ...doc,
      clips: [{ ...audio, start: 1.5, trackId: 'later' }, doc.clips[1]],
    })

    onCommit.mockClear()
    await pointer(gain, 'pointerdown', 240, 126)
    await pointer(gain, 'pointerup', 240, 119)
    expect(onCommit).toHaveBeenCalledOnce()
    expect(onCommit.mock.lastCall?.[0].clips[0]).toMatchObject({
      start: 1,
      volume: expect.any(Number),
    })
    const adjusted = onCommit.mock.lastCall?.[0].clips[0]
    expect(adjusted?.kind === 'audio' && adjusted.volume).toBeGreaterThan(1)
  } finally {
    await act(async () => root.unmount())
  }
})

vi.mock('@opengencanvas/ui/components/ui/toast-provider', () => ({
  useNotifications: () => ({ info() {}, error() {}, dismiss() {} }),
}))

// Select the 2D overload, independent of the WebGPU ambient declarations.
const canvas2D: { getContext: (context: '2d') => CanvasRenderingContext2D | null } =
  HTMLCanvasElement.prototype
