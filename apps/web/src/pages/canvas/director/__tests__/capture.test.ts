import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  recordDirectorViewportVideo,
  resolveDirectorVideoMimeType,
} from '@/pages/canvas/director/rendering/capture'

afterEach(() => vi.unstubAllGlobals())

function recorderFixture() {
  const stopTrack = vi.fn<() => void>()
  class Recorder extends EventTarget {
    static isTypeSupported = () => true
    static current: Recorder
    mimeType = 'video/mp4'
    state = 'inactive'
    constructor() {
      super()
      Recorder.current = this
    }
    start() {
      this.state = 'recording'
    }
    stop() {
      this.state = 'inactive'
      this.dispatchEvent(new Event('stop'))
    }
  }
  const stream = { getTracks: () => [{ stop: stopTrack }] }
  const captureStream = vi.fn<(fps: number) => typeof stream>().mockReturnValue(stream)
  class Canvas {
    captureStream(fps: number) {
      return captureStream(fps)
    }
  }
  vi.stubGlobal('HTMLCanvasElement', Canvas)
  vi.stubGlobal('document', { querySelector: () => new Canvas() })
  vi.stubGlobal('MediaRecorder', Recorder)
  return { Recorder, stopTrack, captureStream }
}

describe('director recording resource lifetime', () => {
  it('prefers native MP4 and falls back to actual WebM support', () => {
    expect(resolveDirectorVideoMimeType((s) => s === 'video/mp4')).toBe('video/mp4')
    expect(resolveDirectorVideoMimeType((s) => s === 'video/webm')).toBe('video/webm')
    expect(resolveDirectorVideoMimeType(() => false)).toBeUndefined()
  })
  it('stops recording and releases tracks when cancelled before playback ends', async () => {
    const { Recorder, stopTrack } = recorderFixture()
    const abort = new AbortController()
    const result = recordDirectorViewportVideo({
      signal: abort.signal,
      onRecordingStarted: () => {},
      waitForPlaybackEnd: () => new Promise(() => {}),
    })
    abort.abort()
    await expect(result).rejects.toMatchObject({ name: 'AbortError' })
    expect(Recorder.current.state).toBe('inactive')
    expect(stopTrack).toHaveBeenCalledOnce()
  })
  it('fails promptly on recorder error without waiting for a long timeline', async () => {
    const { Recorder, stopTrack } = recorderFixture()
    const result = recordDirectorViewportVideo({
      onRecordingStarted: () => {},
      waitForPlaybackEnd: () => new Promise(() => {}),
    })
    Recorder.current.dispatchEvent(new Event('error'))
    await expect(result).rejects.toThrow('Unable to record')
    expect(stopTrack).toHaveBeenCalledOnce()
  })
  it('records using the chosen capture rate without changing the default', async () => {
    const { captureStream } = recorderFixture()
    await recordDirectorViewportVideo({
      fps: 120,
      onRecordingStarted: () => {},
      waitForPlaybackEnd: () => Promise.resolve(),
    })
    expect(captureStream).toHaveBeenCalledWith(120)
    await recordDirectorViewportVideo({
      onRecordingStarted: () => {},
      waitForPlaybackEnd: () => Promise.resolve(),
    })
    expect(captureStream).toHaveBeenLastCalledWith(30)
  })
  it('releases the captured stream if recorder construction fails', async () => {
    const { stopTrack } = recorderFixture()
    class BrokenRecorder {
      static isTypeSupported = () => true
      constructor() {
        throw new Error('codec initialization failed')
      }
    }
    vi.stubGlobal('MediaRecorder', BrokenRecorder)
    await expect(
      recordDirectorViewportVideo({
        onRecordingStarted: () => {},
        waitForPlaybackEnd: () => Promise.resolve(),
      }),
    ).rejects.toThrow('codec initialization failed')
    expect(stopTrack).toHaveBeenCalledOnce()
  })
})
