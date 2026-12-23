import type { PenElement } from './types'

export const sampleBezierPoints = (
  anchors: NonNullable<PenElement['anchors']>,
  closed?: boolean,
) => {
  const samples: Array<{ x: number; y: number }> = []
  if (anchors.length === 0) return samples
  const pushSegment = (
    p0: { x: number; y: number },
    p1: { x: number; y: number },
    p2: { x: number; y: number },
    p3: { x: number; y: number },
  ) => {
    const steps = 20
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps
      const mt = 1 - t
      const x = mt ** 3 * p0.x + 3 * mt ** 2 * t * p1.x + 3 * mt * t ** 2 * p2.x + t ** 3 * p3.x
      const y = mt ** 3 * p0.y + 3 * mt ** 2 * t * p1.y + 3 * mt * t ** 2 * p2.y + t ** 3 * p3.y
      samples.push({ x, y })
    }
  }
  for (let i = 1; i < anchors.length; i += 1) {
    const prev = anchors[i - 1]
    const curr = anchors[i]
    const cp1 = prev.out ?? prev
    const cp2 = curr.in ?? curr
    pushSegment(prev, cp1, cp2, curr)
  }
  if (closed && anchors.length > 2) {
    const last = anchors[anchors.length - 1]
    const first = anchors[0]
    const cp1 = last.out ?? last
    const cp2 = first.in ?? first
    pushSegment(last, cp1, cp2, first)
  }
  return samples
}
