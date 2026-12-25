import { clipDuration, isMainClip } from './clip-timing'
import { resolveTransitions } from './transition-seams'
import type { MediaClip, VideoEditDocument } from '../types'

// 仅在读取旧工程时识别重叠接缝。编辑中的裁剪也可能暂时重叠，不能在布局阶段迁移。
export function readEditTransitions(doc: VideoEditDocument): VideoEditDocument {
  const changed = new Map<string, MediaClip>()
  let previous: MediaClip | undefined
  for (const clip of doc.clips) {
    if (!isMainClip(clip)) continue
    const left = previous
    previous = clip
    const tr = clip.transition
    if (!left || !tr || tr.from !== left.id) continue
    const overlap = left.start + clipDuration(left) - clip.start
    if (overlap <= 0 || Math.abs(overlap - tr.duration) > 1e-6) continue

    // 以原重叠区中点为切点，保留原素材范围和淡化基准，后续镜头、配音与字幕无需移动。
    const half = overlap / 2
    const prior = changed.get(left.id) ?? left
    changed.set(left.id, {
      ...prior,
      out: left.out - half * left.speed,
      fadeRange: left.fadeRange ?? {
        in: left.in,
        out: left.out,
        speed: left.speed,
      },
    })
    changed.set(clip.id, {
      ...clip,
      start: clip.start + half,
      in: clip.in + half * clip.speed,
      fadeRange: clip.fadeRange ?? {
        in: clip.in,
        out: clip.out,
        speed: clip.speed,
      },
    })
  }
  const clips = resolveTransitions(
    changed.size ? doc.clips.map((clip) => changed.get(clip.id) ?? clip) : doc.clips,
  )
  return clips === doc.clips ? doc : { ...doc, clips }
}
