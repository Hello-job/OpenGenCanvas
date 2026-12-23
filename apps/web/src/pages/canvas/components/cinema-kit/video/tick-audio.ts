import { mediaRoot } from './previews'

export const tickFile = mediaRoot + 'slider-sound.mp3'

// Speed is measured in pixels per second, in either direction.
export function tickDynamics(velocity: number) {
  const speed = Math.min(1, Math.abs(velocity) / 3000)
  return { rate: 0.85 + 0.65 * speed, gain: 0.15 + 0.4 * speed }
}

export function createTickPlayer() {
  let context: AudioContext | undefined
  let sample: AudioBuffer | undefined
  let lastPlay = -Infinity

  async function prime() {
    if (context || typeof AudioContext === 'undefined') return
    try {
      const audio = new AudioContext()
      context = audio
      const response = await fetch(tickFile)
      if (!response.ok) throw new Error(String(response.status))
      const decoded = await audio.decodeAudioData(await response.arrayBuffer())
      if (context === audio) sample = decoded
    } catch {
      // The ruler can still be used when an audio device or decoding is unavailable.
    }
  }

  function play(velocity = 0) {
    if (!context || !sample) return
    const now = performance.now()
    if (now - lastPlay < 20) return
    lastPlay = now
    if (context.state === 'suspended') void context.resume().catch(() => {})
    const source = context.createBufferSource()
    const volume = context.createGain()
    const { rate, gain } = tickDynamics(velocity)
    source.buffer = sample
    source.playbackRate.value = rate
    volume.gain.value = gain
    source.connect(volume)
    volume.connect(context.destination)
    source.start(0, 0, 0.05)
  }

  function dispose() {
    void context?.close().catch(() => {})
    sample = undefined
    context = undefined
    lastPlay = -Infinity
  }
  return { prime, play, dispose }
}
