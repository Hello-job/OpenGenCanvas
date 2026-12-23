import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  audioPeaks,
  decodeAudioAsset,
  encodeAudioWAV,
  type AudioSamples,
} from '@/pages/canvas/editor/audio/processing'
import type { AudioAsset } from '@/pages/canvas/editor/audio/assets'

function samples(data: number[][], sampleRate = 8000): AudioSamples {
  return {
    sampleRate,
    numberOfChannels: data.length,
    length: data[0].length,
    duration: data[0].length / sampleRate,
    getChannelData: (c) => Float32Array.from(data[c]),
  }
}

describe('audio crop bytes', () => {
  it('writes PCM16 RIFF/WAVE with the exact selected frames, interleaved channels, rate and duration', async () => {
    const source = samples([
      [0, -1, 0.5, 1, 0],
      [0, 1, -0.5, -1, 0],
    ])
    const blob = encodeAudioWAV(source, [1 / 8000, 4 / 8000]),
      bytes = new DataView(await blob.arrayBuffer()),
      text = new TextDecoder()
    expect(blob.type).toBe('audio/wav')
    expect(blob.size).toBe(44 + 3 * 2 * 2)
    expect(text.decode(bytes.buffer.slice(0, 4))).toBe('RIFF')
    expect(text.decode(bytes.buffer.slice(8, 16))).toBe('WAVEfmt ')
    expect(bytes.getUint32(4, true)).toBe(blob.size - 8)
    expect(bytes.getUint16(20, true)).toBe(1)
    expect(bytes.getUint16(22, true)).toBe(2)
    expect(bytes.getUint32(24, true)).toBe(8000)
    expect(bytes.getUint32(28, true)).toBe(32000)
    expect(bytes.getUint16(32, true)).toBe(4)
    expect(bytes.getUint16(34, true)).toBe(16)
    expect(text.decode(bytes.buffer.slice(36, 40))).toBe('data')
    expect(bytes.getUint32(40, true)).toBe(12)
    expect(Array.from({ length: 6 }, (_, i) => bytes.getInt16(44 + i * 2, true))).toEqual([
      -32768, 32767, 16384, -16384, 32767, -32768,
    ])
  })
  it('clamps samples without wrapping and does not mutate the input', async () => {
    const values = [2, -2, 0],
      source = samples([values])
    const view = new DataView(await encodeAudioWAV(source, [0, source.duration]).arrayBuffer())
    expect(view.getInt16(44, true)).toBe(32767)
    expect(view.getInt16(46, true)).toBe(-32768)
    expect(values).toEqual([2, -2, 0])
  })
  it('rejects invalid ranges, non-finite samples and oversized exports before allocation', () => {
    const source = samples([[0, 1]])
    for (const range of [
      [-1, 1],
      [0, NaN],
      [0, Infinity],
      [1, 0],
      [0, 1],
      [0, 0],
    ] as [number, number][])
      expect(() => encodeAudioWAV(source, range)).toThrow('裁剪范围')
    expect(() => encodeAudioWAV(samples([[NaN]]), [0, 1 / 8000])).toThrow('采样')
    expect(() =>
      encodeAudioWAV(
        { ...source, length: 32 * 1024 * 1024, duration: (32 * 1024 * 1024) / 8000 },
        [0, 3000],
      ),
    ).toThrow('32 MB')
  })
  it('uses all channel peaks and preserves silence instead of inventing waveform bars', () => {
    expect(audioPeaks(samples([[0, 0, 0, 0]]), 2)).toEqual([0, 0])
    expect(
      audioPeaks(
        samples([
          [0, 0, 0.2, 0],
          [0, -0.8, 0, 0.5],
        ]),
        2,
      ),
    ).toEqual([Math.abs(Math.fround(-0.8)), 0.5])
  })
})

describe('audio decoding resources', () => {
  afterEach(() => vi.unstubAllGlobals())
  const asset: AudioAsset = {
    id: crypto.randomUUID(),
    contentType: 'audio/wav',
    byteSize: 100,
    width: 0,
    height: 0,
    createdAt: '',
    url: '/api/v1/audio-assets/owned',
  }
  it('bounds editing before download and preserves explicit media read failures', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 404 }))
    vi.stubGlobal('fetch', fetcher)
    await expect(decodeAudioAsset(asset, 601, new AbortController().signal)).rejects.toThrow(
      '10 分钟',
    )
    expect(fetcher).not.toHaveBeenCalled()
    await expect(decodeAudioAsset(asset, 2, new AbortController().signal)).rejects.toThrow(
      '读取失败',
    )
    expect(fetcher).toHaveBeenCalledWith(
      asset.url,
      expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' }),
    )
  })
  it('closes the decoder on invalid media', async () => {
    const close = vi.fn<() => Promise<void>>(async () => {})
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => new Response(new Uint8Array([1]))),
    )
    vi.stubGlobal(
      'AudioContext',
      class {
        close = close
        decodeAudioData = vi.fn<() => Promise<AudioSamples>>(async () => {
          throw new Error('invalid audio')
        })
      },
    )
    await expect(decodeAudioAsset(asset, 2, new AbortController().signal)).rejects.toThrow(
      'invalid audio',
    )
    expect(close).toHaveBeenCalledTimes(1)
  })
  it('discards a late decode after cancellation and still closes the context', async () => {
    const close = vi.fn<() => Promise<void>>(async () => {}),
      abort = new AbortController()
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => new Response(new Uint8Array([1]))),
    )
    vi.stubGlobal(
      'AudioContext',
      class {
        close = close
        decodeAudioData = vi.fn<() => Promise<AudioSamples>>(async () => {
          abort.abort(new Error('cancelled'))
          return samples([[0]])
        })
      },
    )
    await expect(decodeAudioAsset(asset, 2, abort.signal)).rejects.toThrow('cancelled')
    expect(close).toHaveBeenCalledTimes(1)
  })
})
