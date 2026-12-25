import type { MediaClip } from '../types'
import { audioGain, clipDuration } from './timeline'

// 以整个裁剪片段的强度为准，水平滚动和缩放时沿用同一比例。
export function waveformRange(
  samples: number[],
  duration: number,
  inPoint: number,
  outPoint: number,
) {
  const start = (inPoint / duration) * samples.length
  const span = ((outPoint - inPoint) / duration) * samples.length
  const first = Math.floor(start)
  const last = Math.ceil((outPoint / duration) * samples.length) - 1
  let level = 0.01
  for (let i = first; i <= last; i++) level = Math.max(level, samples[i] ?? 0)
  return { samples, start, span, first, last, level }
}

export function sampleTimelineWaveform(
  range: ReturnType<typeof waveformRange>,
  clip: MediaClip,
  width: number,
  left: number,
  right: number,
) {
  const { samples, start, span, first, last, level } = range
  const density = span / width
  const length = clipDuration(clip)
  const peaks: number[] = []
  const rms: number[] | undefined = density > 1 ? [] : undefined
  for (let x = left; x < right; x++) {
    const center = (x + Math.min(x + 1, width)) / 2
    let peak = 0,
      body = 0
    // 外层保留每像素的峰值，内层反映这段时间的能量。只取最大值会抹平节奏。
    if (density >= 1) {
      const from = Math.floor(start + density * x)
      const to = x + 1 >= width ? last + 1 : Math.floor(start + density * (x + 1))
      let energy = 0
      for (let j = from; j < to; j++) {
        const sample = samples[j]
        peak = Math.max(peak, sample)
        energy += sample * sample
      }
      body = Math.sqrt(energy / (to - from))
    } else {
      const at = Math.min(last, Math.max(first, start + density * center - 0.5))
      const lo = Math.floor(at)
      const mix = at - lo
      peak = samples[lo] * (1 - mix) + samples[Math.ceil(at)] * mix
      body = peak
    }
    const time = clip.start + (length * center) / width
    const gain = audioGain(clip, time)
    // 正增益只在显示时压缩动态范围，避免一调高音量就整段顶格。
    if (gain > 1) {
      const exponent = 1 / (1 + 0.5 * Math.log10(gain))
      peaks.push((peak / level) ** exponent)
      rms?.push((body / level) ** exponent)
    } else {
      peaks.push((peak / level) * gain)
      rms?.push((body / level) * gain)
    }
  }
  return { peaks, rms }
}
