import { expect, it } from 'vitest'
import { Quaternion, Vector3 } from 'three'
import {
  insertStudioShot,
  sampleActorTrack,
  splitStudioShot,
  studioShotAt,
} from '@/pages/studio/scene/choreography'
import { cameraPath, emptyStudioDocument, studioActor } from '@/pages/studio/scene/document'
import { sampleCameraPath } from '@/pages/studio/scene/motion'
import { mergeStudioResult } from '@/pages/studio/scene/merge'
import type { StudioActorTrack } from '@/types/studio'

const track: StudioActorTrack = {
  id: 'walk',
  actorId: 'actor',
  name: '人物',
  faceMovement: true,
  keys: [
    { time: 0, position: [0, 0, 0], yaw: 0 },
    { time: 4, position: [0, 0, 8], yaw: 0 },
    { time: 6, position: [0, 0, 8], yaw: 0 },
    { time: 10, position: [8, 0, 8], yaw: Math.PI / 2 },
  ],
}
it('samples motion, holds, turns and backward scrubbing without accumulated lag', () => {
  expect(sampleActorTrack(track, 2).position).toEqual([0, 0, 4])
  expect(sampleActorTrack(track, 5)).toEqual({ position: [0, 0, 8], yaw: 0 })
  expect(sampleActorTrack(track, 8).yaw).toBeCloseTo(Math.PI / 2)
  expect(sampleActorTrack(track, 2).position).toEqual([0, 0, 4])
  expect(sampleActorTrack(track, 100).position).toEqual([8, 0, 8])
})
it('world-space follow keeps a stable offset across a subject turn', () => {
  const path = {
    ...cameraPath('camera', [0, 2, -5], [0, 1, 0], 10, 'draw'),
    tracking: 'follow' as const,
    followSpace: 'world' as const,
    points: [
      [0, 2, -5],
      [0, 2, -5],
    ] as [number, number, number][],
  }
  const frame = sampleCameraPath(
    path,
    8,
    [8, 0, 8],
    new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2),
  )
  expect(frame.position).toEqual([8, 2, 3])
  expect(frame.lookAt).toEqual([8, 1, 8])
})
it('inserts and splits cuts without overlap and switches exactly on the boundary', () => {
  const shots = insertStudioShot([{ id: 'a', cameraId: 'wide', start: 0, end: 10 }], {
    id: 'b',
    cameraId: 'close',
    start: 3,
    end: 6,
  })
  expect(shots.map(({ start, end, cameraId }) => [start, end, cameraId])).toEqual([
    [0, 3, 'wide'],
    [3, 6, 'close'],
    [6, 10, 'wide'],
  ])
  expect(studioShotAt(shots, 3, 10)?.cameraId).toBe('close')
  expect(studioShotAt(shots, 10, 10)?.cameraId).toBe('wide')
  expect(splitStudioShot(shots, 4).map(({ start, end }) => [start, end])).toEqual([
    [0, 3],
    [3, 4],
    [4, 6],
    [6, 10],
  ])
})
it('retains local blocking edits when agent edits another camera', () => {
  const base = { ...emptyStudioDocument(), actorTracks: [structuredClone(track)] }
  const current = structuredClone(base),
    incoming = structuredClone(base)
  current.actorTracks[0].keys[1].time = 3
  incoming.paths.push(cameraPath('camera', [0, 2, -5], [0, 1, 0], 10, 'dolly'))
  const result = mergeStudioResult(current, base, { document: incoming })
  expect(result.actorTracks?.[0].keys[1].time).toBe(3)
  expect(result.paths).toHaveLength(1)
  expect(studioActor().every((part) => /^[A-Za-z0-9_/-]+$/.test(part.id))).toBe(true)
})

it('preserves locally edited cut intervals when an agent proposes overlapping new cuts', () => {
  const base = {
    ...emptyStudioDocument(),
    shots: [{ id: 'a', cameraId: 'wide', start: 0, end: 10 }],
  }
  const current = {
    ...base,
    shots: [
      { id: 'a', cameraId: 'wide', start: 0, end: 4 },
      { id: 'manual', cameraId: 'close', start: 4, end: 10 },
    ],
  }
  const incoming = {
    ...base,
    shots: [
      { id: 'a', cameraId: 'wide', start: 0, end: 6 },
      { id: 'agent', cameraId: 'other', start: 6, end: 10 },
    ],
  }
  expect(mergeStudioResult(current, base, { document: incoming }).shots).toEqual(current.shots)
})
