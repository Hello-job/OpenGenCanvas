import { describe, expect, it } from 'vitest'
import { createDefaultDirectorProject } from '@/pages/canvas/director/scene/defaults'
import {
  editDirectorObject,
  propertyTime,
  sampleDirectorObject,
  writeProperty,
} from '@/pages/canvas/director/utils/property-animation'
import { getDirectorTimelineDuration } from '@/pages/canvas/director/utils/camera-motion-timeline'

describe('director property keyframes', () => {
  it('samples a keyed axis, edits a new frame, and preserves unkeyed edits', () => {
    const project = createDefaultDirectorProject()
    const base = project.objects[0]
    const animation = writeProperty(writeProperty(undefined, 'positionX', 0, 2), 'positionX', 2, 8)
    const object = { ...base, animation }
    expect(sampleDirectorObject(object, 1).position[0]).toBe(5)
    const edited = editDirectorObject(object, { position: [4, 20, 30] }, 1)
    expect(edited.position).toEqual([base.position[0], 20, 30])
    expect(edited.animation?.positionX).toEqual([
      { time: 0, value: 2 },
      { time: 1, value: 4 },
      { time: 2, value: 8 },
    ])
    expect(object.animation?.positionX).toHaveLength(2)
    expect(writeProperty(edited.animation, 'positionX', 1, null)).toEqual(animation)
    expect(sampleDirectorObject(edited, 3).position).toEqual([8, 20, 30])
    expect(
      getDirectorTimelineDuration({ ...project, objects: [edited], timelineDuration: 1 }),
    ).toBe(2)
  })
  it('replaces a key on the same frame and removes the final empty channel', () => {
    const time = propertyTime(0.99, 24)
    const first = writeProperty(undefined, 'fov', time, 50)
    const updated = writeProperty(first, 'fov', 1, 70)
    expect(updated?.fov).toEqual([{ time: 1, value: 70 }])
    expect(writeProperty(updated, 'fov', 1, null)).toBeUndefined()
  })
})
