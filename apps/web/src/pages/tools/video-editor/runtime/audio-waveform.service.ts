const DEFAULT_BAR_COUNT = 120
const MAX_WAVEFORM_CACHE_ENTRIES = 48
// 长素材也只缓存包络，每段最多约 4 MiB。
const MAX_TIMELINE_SAMPLES = 512 * 1024
type WaveformResolution = number | 'timeline'

const waveformRequestCache = new Map<string, Promise<number[]>>()

function calculateWaveformPeaks(channel: Float32Array, barCount: number) {
  const peaks: number[] = []

  for (let index = 0; index < barCount; index += 1) {
    let peak = 0
    const start = Math.floor((index * channel.length) / barCount)
    const end = Math.max(start + 1, Math.floor(((index + 1) * channel.length) / barCount))
    for (let sampleIndex = start; sampleIndex < end; sampleIndex += 1) {
      peak = Math.max(peak, Math.abs(channel[sampleIndex] ?? 0))
    }
    peaks.push(peak)
  }

  return peaks
}

function calculateTimelineLevels(buffer: AudioBuffer) {
  // 约每毫秒记录一次均方根值，短切片保留细节，限幅后的音乐也能区分强弱。
  const channel = buffer.getChannelData(0)
  const count = Math.min(MAX_TIMELINE_SAMPLES, Math.ceil(buffer.duration * 1000), channel.length)
  const levels: number[] = []
  let start = 0
  for (let i = 0; i < count; i++) {
    const end = Math.floor(((i + 1) * channel.length) / count)
    let energy = 0
    for (let j = start; j < end; j++) energy += channel[j] * channel[j]
    levels.push(Math.sqrt(energy / (end - start)))
    start = end
  }
  return levels
}

async function decodeAudioWaveform(mediaUrl: string, resolution: WaveformResolution) {
  const audioGlobal = globalThis as typeof globalThis & {
    webkitAudioContext?: typeof AudioContext
  }
  const AudioContextConstructor = audioGlobal.AudioContext ?? audioGlobal.webkitAudioContext
  if (!AudioContextConstructor) {
    throw new Error('Web Audio API is unavailable')
  }

  const response = await fetch(mediaUrl)
  if (!response.ok) {
    throw new Error(`Audio waveform request failed: ${response.status}`)
  }

  const context = new AudioContextConstructor()
  try {
    const buffer = await response.arrayBuffer()
    const audioBuffer = await context.decodeAudioData(buffer)
    if (resolution === 'timeline') return calculateTimelineLevels(audioBuffer)
    return calculateWaveformPeaks(audioBuffer.getChannelData(0), resolution)
  } finally {
    if (context.state !== 'closed') {
      await context.close().catch(() => undefined)
    }
  }
}

function trimWaveformCache() {
  while (waveformRequestCache.size > MAX_WAVEFORM_CACHE_ENTRIES) {
    const oldestKey = waveformRequestCache.keys().next().value
    if (oldestKey === undefined) return
    waveformRequestCache.delete(oldestKey)
  }
}

export function loadAudioWaveformPeaks(
  mediaUrl: string,
  resolution: WaveformResolution = DEFAULT_BAR_COUNT,
) {
  const cacheKey = `${resolution}:${mediaUrl}`
  const cachedRequest = waveformRequestCache.get(cacheKey)
  if (cachedRequest) {
    waveformRequestCache.delete(cacheKey)
    waveformRequestCache.set(cacheKey, cachedRequest)
    return cachedRequest
  }

  const request = decodeAudioWaveform(mediaUrl, resolution)
  waveformRequestCache.set(cacheKey, request)
  trimWaveformCache()
  void request.catch(() => {
    if (waveformRequestCache.get(cacheKey) === request) {
      waveformRequestCache.delete(cacheKey)
    }
  })
  return request
}

export function clearAudioWaveformCache() {
  waveformRequestCache.clear()
}
