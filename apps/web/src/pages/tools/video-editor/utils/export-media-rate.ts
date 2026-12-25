export type VideoRate = { timebase: number; ntsc: boolean; frames?: number }

export type ProbeStream =
  | { codec_type: 'audio'; channels: number; sample_rate: string }
  | {
      codec_type: 'video'
      avg_frame_rate?: string
      r_frame_rate?: string
      nb_frames?: string
    }

// XMEML 只支持整数时基和 1000/1001 的 NTSC 时基。可变帧率优先匹配可表达的帧率。
export function videoRate(
  stream: Extract<ProbeStream, { codec_type: 'video' }>,
): VideoRate | undefined {
  for (const rate of [stream.avg_frame_rate, stream.r_frame_rate]) {
    if (!rate) continue
    const [n, d] = rate.split('/').map(Number)
    const fps = n / d
    if (!Number.isFinite(fps) || fps < 1) continue
    const timebase = Math.round(fps)
    const ntsc = Math.abs(fps - (timebase * 1000) / 1001) < 0.001
    if (!ntsc && Math.abs(fps - timebase) >= 0.001) continue
    const count = Number(stream.nb_frames)
    return { timebase, ntsc, frames: count > 0 ? count : undefined }
  }
}
