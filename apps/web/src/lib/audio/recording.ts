import { encodeAudioWAV } from '@/pages/canvas/editor/audio/processing'
export type VoiceRecording = { stop: () => void; cancel: () => void }
export function recordVoiceSample(callbacks: {
  ready: (blob: Blob) => void
  error: (error: Error) => void
  time: (seconds: number) => void
  started: () => void
}): VoiceRecording {
  let cancelled = false,
    stopping = false,
    recorder: MediaRecorder | undefined,
    stream: MediaStream | undefined
  let interval: ReturnType<typeof setInterval> | undefined,
    limit: ReturnType<typeof setTimeout> | undefined
  const release = () => {
    stream?.getTracks().forEach((track) => track.stop())
    clearInterval(interval)
    clearTimeout(limit)
  }
  const stop = () => {
    stopping = true
    if (recorder?.state === 'recording') recorder.stop()
    release()
  }
  const cancel = () => {
    cancelled = true
    stop()
  }
  void (async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')
        throw new Error('当前浏览器无法录音，请上传 MP3 或 WAV')
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, sampleRate: 24000 },
        video: false,
      })
      if (cancelled || stopping) {
        release()
        return
      }
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((mime) =>
        MediaRecorder.isTypeSupported(mime),
      )
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      const parts: Blob[] = []
      let size = 0
      recorder.ondataavailable = (event) => {
        if (event.data.size) {
          size += event.data.size
          parts.push(event.data)
        }
        if (size > 20 * 1024 * 1024) stop()
      }
      recorder.onerror = () => {
        cancel()
        callbacks.error(new Error('录音中断，请重试'))
      }
      recorder.onstop = () => {
        release()
        if (cancelled) return
        void (async () => {
          let context: AudioContext | undefined
          try {
            if (size > 20 * 1024 * 1024) throw new Error('录音超过 20 MB')
            context = new AudioContext({ sampleRate: 24000 })
            const buffer = await context.decodeAudioData(
              await new Blob(parts, { type: recorder?.mimeType }).arrayBuffer(),
            )
            if (cancelled) return
            if (buffer.duration < 10 || buffer.duration > 300.5)
              throw new Error('录音需要 10 秒到 5 分钟')
            const mono = context.createBuffer(
              1,
              Math.min(buffer.length, 300 * buffer.sampleRate),
              buffer.sampleRate,
            )
            const output = mono.getChannelData(0)
            for (let c = 0; c < buffer.numberOfChannels; c++) {
              const input = buffer.getChannelData(c)
              for (let i = 0; i < output.length; i++)
                output[i] += input[i] / buffer.numberOfChannels
            }
            const blob = encodeAudioWAV(mono, [0, mono.duration])
            if (!cancelled) callbacks.ready(blob)
          } catch (error) {
            if (!cancelled)
              callbacks.error(
                error instanceof Error ? error : new Error('录音读取失败，请上传音频'),
              )
          } finally {
            await context?.close()
          }
        })()
      }
      recorder.start(1000)
      callbacks.started()
      const start = performance.now()
      interval = setInterval(
        () => callbacks.time(Math.min(300, Math.floor((performance.now() - start) / 1000))),
        250,
      )
      limit = setTimeout(stop, 300000)
    } catch (error) {
      release()
      if (!cancelled)
        callbacks.error(
          error instanceof DOMException && error.name === 'NotAllowedError'
            ? new Error('麦克风权限未开启，请允许录音或上传音频')
            : error instanceof Error
              ? error
              : new Error('麦克风不可用'),
        )
    }
  })()
  return { stop, cancel }
}
