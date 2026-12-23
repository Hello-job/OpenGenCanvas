import { afterEach, describe, expect, it, vi } from 'vitest'
import { recordVoiceSample } from '@/lib/audio/recording'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})
const callbacks = () => ({
  ready: vi.fn<(blob: Blob) => void>(),
  error: vi.fn<(error: Error) => void>(),
  time: vi.fn<(seconds: number) => void>(),
  started: vi.fn<() => void>(),
})
describe('voice recording resource ownership', () => {
  it('stops tracks if the permission request resolves after the dialog was cancelled', async () => {
    let resolve!: (stream: MediaStream) => void
    const stop = vi.fn<() => void>(),
      cb = callbacks()
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: vi.fn<() => Promise<unknown>>(
          () =>
            new Promise<MediaStream>((r) => {
              resolve = r
            }),
        ),
      },
    })
    vi.stubGlobal('MediaRecorder', vi.fn<() => void>())
    const recording = recordVoiceSample(cb)
    recording.cancel()
    resolve({ getTracks: () => [{ stop }] } as unknown as MediaStream)
    await Promise.resolve()
    await Promise.resolve()
    expect(stop).toHaveBeenCalledOnce()
    expect(cb.started).not.toHaveBeenCalled()
    expect(cb.ready).not.toHaveBeenCalled()
    expect(cb.error).not.toHaveBeenCalled()
  })
  it('releases the microphone before decoding and suppresses a late decode on cancel', async () => {
    let resolve!: (buffer: AudioBuffer) => void
    const stop = vi.fn<() => void>(),
      close = vi.fn<() => void>(),
      cb = callbacks()
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: vi.fn<() => Promise<unknown>>(async () => ({ getTracks: () => [{ stop }] })),
      },
    })
    vi.stubGlobal(
      'MediaRecorder',
      class {
        static isTypeSupported() {
          return true
        }
        state = 'inactive'
        ondataavailable?: (e: { data: Blob }) => void
        onstop?: () => void
        start() {
          this.state = 'recording'
        }
        stop() {
          this.state = 'inactive'
          this.ondataavailable?.({ data: new Blob(['sample']) })
          this.onstop?.()
        }
      },
    )
    vi.stubGlobal(
      'AudioContext',
      class {
        decodeAudioData() {
          expect(stop).toHaveBeenCalled()
          return new Promise<AudioBuffer>((r) => {
            resolve = r
          })
        }
        close = close
      },
    )
    const recording = recordVoiceSample(cb)
    await vi.waitFor(() => expect(cb.started).toHaveBeenCalledOnce())
    recording.stop()
    expect(stop).toHaveBeenCalled()
    await vi.waitFor(() => expect(resolve).toBeTypeOf('function'))
    recording.cancel()
    resolve({ duration: 12 } as AudioBuffer)
    await vi.waitFor(() => expect(close).toHaveBeenCalledOnce())
    expect(cb.ready).not.toHaveBeenCalled()
    expect(cb.error).not.toHaveBeenCalled()
  })
  it('reports denied permission without retaining a device or creating a context', async () => {
    const cb = callbacks()
    vi.stubGlobal('navigator', {
      mediaDevices: {
        getUserMedia: vi.fn<() => Promise<unknown>>(async () => {
          throw new DOMException('denied', 'NotAllowedError')
        }),
      },
    })
    vi.stubGlobal('MediaRecorder', vi.fn<() => void>())
    recordVoiceSample(cb)
    await vi.waitFor(() => expect(cb.error).toHaveBeenCalledOnce())
    expect(cb.error.mock.calls[0][0].message).toContain('麦克风权限')
    expect(cb.started).not.toHaveBeenCalled()
  })
})
