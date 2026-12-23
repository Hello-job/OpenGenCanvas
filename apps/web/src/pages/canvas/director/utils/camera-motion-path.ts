import { CubicBezierCurve3, CurvePath, Vector3 } from 'three'

import type {
  DirectorCameraPath,
  DirectorCameraPathEasing,
  DirectorVector3,
} from '@/types/director'

const ZERO: DirectorVector3 = [0, 0, 0]

function vector(value: DirectorVector3) {
  return new Vector3(value[0], value[1], value[2])
}

function add(a: DirectorVector3, b: DirectorVector3) {
  return new Vector3(a[0] + b[0], a[1] + b[1], a[2] + b[2])
}

function toTuple(value: Vector3): DirectorVector3 {
  return [value.x, value.y, value.z]
}

export function easeDirectorCameraProgress(progress: number, easing: DirectorCameraPathEasing) {
  const t = Math.min(1, Math.max(0, progress))
  if (easing === 'ease-in') return t * t
  if (easing === 'ease-out') return 1 - (1 - t) * (1 - t)
  if (easing === 'ease-in-out') {
    return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
  }
  return t
}

export type DirectorCameraPathSample = {
  position: DirectorVector3
  tangent: DirectorVector3
  roll: number
  fov: number
}

export type DirectorCameraPathEvaluator = {
  sample: (progress: number) => DirectorCameraPathSample | null
  polyline: DirectorVector3[]
}

export function createDirectorCameraPathEvaluator(
  path: DirectorCameraPath,
): DirectorCameraPathEvaluator {
  const curve = new CurvePath<Vector3>()
  const points = path.points
  const segmentCount = path.closed ? points.length : points.length - 1

  for (let index = 0; index < segmentCount; index += 1) {
    const from = points[index]
    const to = points[(index + 1) % points.length]
    if (!from || !to) continue
    curve.add(
      new CubicBezierCurve3(
        vector(from.position),
        add(from.position, from.outTangent ?? ZERO),
        add(to.position, to.inTangent ?? ZERO),
        vector(to.position),
      ),
    )
  }

  if (curve.curves.length === 0) {
    return { sample: () => null, polyline: [] }
  }

  const segmentLengths = curve.curves.map((segment) => segment.getLength())
  const weights = segmentLengths.map((length, index) => {
    const from = points[index]
    const to = points[(index + 1) % points.length]
    const speed = Math.max(0.05, ((from?.speed ?? 1) + (to?.speed ?? 1)) / 2)
    return length / speed
  })
  const totalWeight = weights.reduce((sum, value) => sum + value, 0) || 1
  const segmentEnds: number[] = []
  weights.reduce((sum, value) => {
    const next = sum + value / totalWeight
    segmentEnds.push(next)
    return next
  }, 0)

  const sample = (progress: number): DirectorCameraPathSample | null => {
    const eased = easeDirectorCameraProgress(progress, path.easing)
    let segmentIndex = segmentEnds.findIndex((end) => eased <= end)
    if (segmentIndex < 0) segmentIndex = segmentEnds.length - 1
    const start = segmentIndex === 0 ? 0 : (segmentEnds[segmentIndex - 1] ?? 0)
    const end = segmentEnds[segmentIndex] ?? 1
    const local = end === start ? 0 : (eased - start) / (end - start)
    const segment = curve.curves[segmentIndex]
    const from = points[segmentIndex]
    const to = points[(segmentIndex + 1) % points.length]
    if (!segment || !from || !to) return null

    return {
      position: toTuple(segment.getPoint(local)),
      tangent: toTuple(segment.getTangent(local).normalize()),
      roll: from.roll + (to.roll - from.roll) * local,
      fov: from.fov + (to.fov - from.fov) * local,
    }
  }

  return {
    sample,
    polyline: curve.getSpacedPoints(Math.max(48, curve.curves.length * 32)).map(toTuple),
  }
}
