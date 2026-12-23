import {
  AnimationClip,
  AnimationMixer,
  Group,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
} from 'three'
import { describe, expect, it } from 'vitest'
import { cameraPath } from '@/pages/studio/scene/document'
import { sampleCameraPath } from '@/pages/studio/scene/motion'

describe('studio camera path sampling', () => {
  it('clamps before/after and preserves target and endpoints', () => {
    const path = cameraPath('camera', [5, 2, 0], [0, 1, 0], 10, 'dolly')
    path.start = 2
    expect(sampleCameraPath(path, -10).position).toEqual(path.points[0])
    expect(sampleCameraPath(path, 100).position).toEqual(path.points.at(-1))
    expect(sampleCameraPath(path, 7, [1, 2, 3]).lookAt).toEqual([1, 2, 3])
  })
  it('samples a full orbit without nonfinite positions or a gap at its seam', () => {
    const path = cameraPath('camera', [5, 2, 0], [0, 1, 0], 10, 'orbit')
    for (let i = 0; i <= 300; i++)
      expect(sampleCameraPath(path, i / 30).position.every(Number.isFinite)).toBe(true)
    const a = sampleCameraPath(path, 0).position,
      b = sampleCameraPath(path, 10).position
    expect(Math.hypot(...a.map((x, i) => x - b[i]))).toBeLessThan(0.001)
  })
})

// Use actual animated world poses, including rotated/scaled parents, then scrub backwards.
it('keeps a third-person camera behind a moving and turning actor at arbitrary times', () => {
  const parent = new Group()
  parent.position.set(10, 0, 4)
  parent.scale.setScalar(2)
  const actor = new Group()
  actor.name = 'Actor'
  parent.add(actor)
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2)
  const mixer = new AnimationMixer(parent)
  mixer
    .clipAction(
      new AnimationClip('Walk', 10, [
        new VectorKeyframeTrack('Actor.position', [0, 5, 10], [0, 0, 0, 0, 0, 5, 5, 0, 5]),
        new QuaternionKeyframeTrack(
          'Actor.quaternion',
          [0, 5, 10],
          [0, 0, 0, 1, ...turn.toArray(), ...turn.toArray()],
        ),
      ]),
    )
    .play()
  const path = cameraPath('camera', [0, 2, -5], [0, 1, 0], 10, 'dolly')
  path.points = [
    [0, 2, -5],
    [0, 2, -5],
  ]
  path.tracking = 'follow'
  path.targetId = 'base/actor'
  for (const time of [0, 5, 8, 5, 0]) {
    mixer.setTime(time)
    const origin = actor.getWorldPosition(new Vector3())
    const rotation = actor.getWorldQuaternion(new Quaternion())
    const frame = sampleCameraPath(path, time, origin.toArray(), rotation)
    const relative = new Vector3(...frame.position)
      .sub(origin)
      .applyQuaternion(rotation.clone().invert())
    expect(relative.x).toBeCloseTo(0)
    expect(relative.y).toBeCloseTo(2)
    expect(relative.z).toBeCloseTo(-5)
    expect(new Vector3(...frame.lookAt).distanceTo(origin)).toBeCloseTo(1)
    expect(sampleCameraPath(path, time, origin.toArray(), rotation)).toEqual(frame)
  }
})
