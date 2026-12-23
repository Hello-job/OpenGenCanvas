import { afterEach, expect, it, vi } from 'vitest'
import { encodeCanvasFrames } from '@/lib/media/video/encode-frames'

const { add, track, cancel } = vi.hoisted(() => ({
  add: vi.fn<(timestamp: number, duration: number) => void>(),
  track: vi.fn<(source: object, meta: { frameRate?: number }) => void>(),
  cancel: vi.fn<() => void>(),
}))
vi.mock('mediabunny', () => ({
  getFirstEncodableVideoCodec: async () => 'avc',
  QUALITY_HIGH: 1_000_000,
  Mp4OutputFormat: class {},
  WebMOutputFormat: class {},
  CanvasSource: class {
    add = add
    close() {}
  },
  StreamTarget: class {
    constructor(readonly stream: WritableStream) {}
  },
  Output: class {
    constructor(readonly options: { target: { stream: WritableStream } }) {}
    addVideoTrack = track
    cancel = cancel
    async start() {}
    async finalize() {
      await this.options.target.stream.getWriter().write({ position: 0, data: Uint8Array.of(1) })
    }
  },
}))

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

function options(duration: number) {
  vi.stubGlobal('VideoEncoder', class {})
  return {
    canvas: { width: 720, height: 1280 } as HTMLCanvasElement,
    format: 'mp4' as const,
    fps: 24,
    duration,
    signal: new AbortController().signal,
    drawFrame: vi.fn<(time: number) => Promise<void>>().mockResolvedValue(undefined),
  }
}

it('encodes every rendered frame with presentation time independent of rendering speed', async () => {
  const settings = options(1.5)
  const result = await encodeCanvasFrames(settings)
  expect(result.type).toBe('video/mp4')
  expect(add).toHaveBeenCalledTimes(36)
  expect(track).toHaveBeenCalledWith(expect.anything(), { frameRate: 24 })
  for (let i = 0; i < 36; i++) {
    expect(settings.drawFrame.mock.calls[i]).toEqual([i / 24])
    expect(add.mock.calls[i][0]).toBe(i / 24)
    expect(add.mock.calls[i][1]).toBeCloseTo(1 / 24)
    expect(settings.drawFrame.mock.invocationCallOrder[i]).toBeLessThan(
      add.mock.invocationCallOrder[i],
    )
  }
})

it('keeps a partial final frame and cancels before encoding an interrupted draw', async () => {
  const settings = options(0.11)
  await encodeCanvasFrames(settings)
  expect(add).toHaveBeenCalledTimes(3)
  expect(add.mock.lastCall?.[1]).toBeCloseTo(0.11 - 2 / 24)
  expect(track).toHaveBeenCalledWith(expect.anything(), {})
  add.mockClear()
  const abort = new AbortController()
  await expect(
    encodeCanvasFrames({
      ...settings,
      signal: abort.signal,
      drawFrame: () => abort.abort(),
    }),
  ).rejects.toMatchObject({ name: 'AbortError' })
  expect(add).not.toHaveBeenCalled()
  expect(cancel).toHaveBeenCalledOnce()
})
