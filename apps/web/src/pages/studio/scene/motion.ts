import { CatmullRomCurve3, Quaternion, Vector3 } from 'three'
import type { StudioCameraPath, StudioVector } from '@/types/studio'

const curves = new WeakMap<StudioCameraPath, CatmullRomCurve3>()

export function sampleCameraPath(
  path: StudioCameraPath,
  time: number,
  target?: StudioVector,
  rotation = new Quaternion(),
) {
  let t = Math.max(0, Math.min(1, (time - path.start) / path.duration))
  if (path.easing === 'ease-in') t *= t
  if (path.easing === 'ease-out') t = 1 - (1 - t) ** 2
  if (path.easing === 'ease-in-out') t = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2
  let curve = curves.get(path)
  if (!curve) {
    curve = new CatmullRomCurve3(
      path.points.map((p) => new Vector3(...p)),
      path.closed,
      'centripetal',
      0.5,
    )
    curves.set(path, curve)
  }
  const position = curve.getPointAt(t)
  if (path.tracking === 'follow' && target) {
    // Offsets are metres, independent of an imported model's scale.
    const origin = new Vector3(...target)
    if (path.followSpace === 'world') rotation = new Quaternion()
    return {
      position: position.applyQuaternion(rotation).add(origin).toArray() as StudioVector,
      lookAt: new Vector3(...path.lookAt)
        .applyQuaternion(rotation)
        .add(origin)
        .toArray() as StudioVector,
    }
  }
  return { position: position.toArray() as StudioVector, lookAt: target ?? path.lookAt }
}
