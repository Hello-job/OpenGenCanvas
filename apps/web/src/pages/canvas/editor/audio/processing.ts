import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import type { AudioAsset } from './assets'
import type { MediaTrimRange } from '@/lib/media/trim-range'

// Native playback supports the whole file. Bound full-buffer editing separately:
// 10 minutes of stereo Float32 at 48 kHz is about 220 MiB before WAV encoding.
export const MAX_AUDIO_EDIT_SECONDS = 600
const MAX_AUDIO_BYTES = 32 * 1024 * 1024
export type AudioSamples = Pick<
  AudioBuffer,
  'sampleRate' | 'length' | 'duration' | 'numberOfChannels' | 'getChannelData'
>

export async function decodeAudioAsset(
  asset: AudioAsset,
  duration: number,
  signal: AbortSignal,
): Promise<AudioBuffer> {
  if (!Number.isFinite(duration) || duration <= 0) throw new Error('音频时长无法读取')
  if (duration > MAX_AUDIO_EDIT_SECONDS) throw new Error('波形与裁剪暂支持 10 分钟以内的音频')
  signal.throwIfAborted()
  const response = await sessionFetch(asset.url, {
    credentials: 'same-origin',
    cache: 'no-store',
    signal,
  })
  if (!response.ok) throw new Error('音频读取失败，请重试')
  const bytes = await response.arrayBuffer()
  signal.throwIfAborted()
  if (!bytes.byteLength || bytes.byteLength > MAX_AUDIO_BYTES) throw new Error('音频超过 32 MB')
  // Decoding is independent of autoplay or microphone permission. Close the context
  // even on invalid media or a late cancellation; no AudioContext is held per node.
  const context = new AudioContext({ sampleRate: 48000 })
  try {
    const buffer = await context.decodeAudioData(bytes)
    signal.throwIfAborted()
    if (buffer.numberOfChannels > 2 || buffer.duration > MAX_AUDIO_EDIT_SECONDS)
      throw new Error('波形与裁剪暂支持 10 分钟以内的单声道或双声道音频')
    return buffer
  } finally {
    await context.close()
  }
}

export function audioPeaks(buffer: AudioSamples, count = 96): number[] {
  const peaks = Array.from({ length: count }, () => 0)
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const samples = buffer.getChannelData(channel)
    for (let index = 0; index < samples.length; index++) {
      const bin = Math.min(count - 1, Math.floor((index * count) / samples.length))
      peaks[bin] = Math.max(peaks[bin], Math.min(1, Math.abs(samples[index])))
    }
  }
  return peaks
}

export function encodeAudioWAV(
  buffer: AudioSamples,
  range: MediaTrimRange,
  targetSeconds?: number,
): Blob {
  const { sampleRate, numberOfChannels: channels, length, duration } = buffer
  if (
    !Number.isInteger(sampleRate) ||
    sampleRate < 8000 ||
    sampleRate > 96000 ||
    !Number.isInteger(channels) ||
    channels < 1 ||
    channels > 2 ||
    !Number.isInteger(length) ||
    length < 1 ||
    !Number.isFinite(duration) ||
    Math.abs(duration - length / sampleRate) > 1 / sampleRate ||
    !range.every(Number.isFinite) ||
    range[0] < 0 ||
    range[1] > duration ||
    range[1] <= range[0]
  )
    throw new Error('音频或裁剪范围无效')
  const start = Math.round(range[0] * sampleRate),
    end = Math.min(length, Math.round(range[1] * sampleRate)),
    span = end - start,
    frames = targetSeconds === undefined ? span : Math.round(sampleRate * targetSeconds),
    dataSize = frames * channels * 2
  if (!Number.isSafeInteger(frames) || span <= 0 || frames <= 0) throw new Error('裁剪片段过短')
  if (dataSize + 44 > MAX_AUDIO_BYTES) throw new Error('裁剪结果超过 32 MB，请缩短选区')
  const bytes = new ArrayBuffer(44 + dataSize),
    view = new DataView(bytes)
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i))
  }
  text(0, 'RIFF')
  view.setUint32(4, bytes.byteLength - 8, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * channels * 2, true)
  view.setUint16(32, channels * 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, dataSize, true)
  for (let channel = 0; channel < channels; channel++) {
    const samples = buffer.getChannelData(channel)
    if (samples.length !== length) throw new Error('音频声道长度不一致')
    for (let index = 0; index < frames; index++) {
      const frame = start + (index % span)
      if (!Number.isFinite(samples[frame])) throw new Error('音频采样无效')
      const value = Math.max(-1, Math.min(1, samples[frame]))
      view.setInt16(
        44 + (index * channels + channel) * 2,
        Math.round(value * (value < 0 ? 32768 : 32767)),
        true,
      )
    }
  }
  return new Blob([bytes], { type: 'audio/wav' })
}
