import { textAnimationRanges } from './text-animation'
import { EDIT_FRAME_RATE } from './timeline'
import { subtitleWords } from './subtitles'
import type { TextClip } from '../types'

/** Half-open intervals mirror preview visibility, including gaps and overlapping text. */
export function textOverlayFrames(
  clips: TextClip[],
  duration: number,
  frameRate = EDIT_FRAME_RATE,
) {
  const points = [
    ...new Set([
      0,
      duration,
      ...clips.flatMap((clip) => {
        const words = subtitleWords(clip)
        const points = words
          .slice(1)
          .map((_, i) => clip.start + ((i + 1) * clip.duration) / words.length)
        for (const motion of textAnimationRanges(clip)) {
          // 对齐工程帧，而非片段起点。入场完成后复用静态图层。
          const end = Math.min(motion.end, duration)
          for (
            let frame = Math.ceil(motion.start * frameRate);
            frame <= Math.ceil(end * frameRate);
            frame++
          ) {
            points.push(frame / frameRate)
          }
        }
        return [clip.start, ...points, clip.start + clip.duration].filter(
          (time) => time > 0 && time < duration,
        )
      }),
    ]),
  ].sort((a, b) => a - b)
  return points.map((time, index) => ({
    time,
    duration: (points[index + 1] ?? duration) - time,
    clips: clips.filter((clip) => clip.start <= time && clip.start + clip.duration > time),
  }))
}
