import type { DirectorSceneObject, DirectorVector3 } from '@/types/director'

export type PropertyAnimation = NonNullable<DirectorSceneObject['animation']>
export type PropertyChannel = keyof PropertyAnimation
export type VectorField = 'position' | 'rotation' | 'scale'
export const axes = ['X', 'Y', 'Z'] as const
export const channelFor = (field: VectorField, axis: number): PropertyChannel =>
  `${field}${axes[axis]}`

export function sampleProperty(
  keys: PropertyAnimation[PropertyChannel],
  time: number,
  base: number,
) {
  if (!keys?.length) return base
  const next = keys.findIndex((key) => key.time >= time)
  if (next < 0) return keys[keys.length - 1].value
  if (next === 0) return keys[0].value
  const left = keys[next - 1],
    right = keys[next]
  return left.value + ((right.value - left.value) * (time - left.time)) / (right.time - left.time)
}

export function sampleDirectorObject(object: DirectorSceneObject, time: number) {
  if (!object.animation) return object
  const result = { ...object }
  for (const field of ['position', 'rotation', 'scale'] as const) {
    result[field] = object[field].map((base, index) =>
      sampleProperty(object.animation?.[channelFor(field, index)], time, base),
    ) as DirectorVector3
  }
  if (object.kind === 'camera')
    result.fov = sampleProperty(object.animation.fov, time, object.fov ?? 50)
  return result
}

export function propertyTime(seconds: number, fps: number) {
  return Math.round((Math.round(seconds * fps) / fps) * 1e6) / 1e6
}

export function writeProperty(
  animation: PropertyAnimation | undefined,
  channel: PropertyChannel,
  time: number,
  value: number | null,
) {
  const updated = { ...animation }
  const keys = (updated[channel] ?? []).filter((key) => Math.abs(key.time - time) > 1e-6)
  if (value !== null) keys.push({ time, value })
  if (keys.length) updated[channel] = keys.sort((a, b) => a.time - b.time)
  else delete updated[channel]
  return Object.keys(updated).length ? updated : undefined
}

// Static axes still edit the base object. An animated axis edits its value at the playhead.
export function editDirectorObject(
  object: DirectorSceneObject,
  patch: Partial<DirectorSceneObject>,
  time: number,
): DirectorSceneObject {
  if (!object.animation || 'animation' in patch) return { ...object, ...patch }
  const result = { ...object, ...patch }
  let animation = object.animation
  for (const field of ['position', 'rotation', 'scale'] as const) {
    const values = patch[field]
    if (!values) continue
    result[field] = values.map((value, index) => {
      const channel = channelFor(field, index),
        keys = object.animation?.[channel]
      if (!keys?.length) return value
      if (Math.abs(sampleProperty(keys, time, value) - value) > 1e-7)
        animation = writeProperty(animation, channel, time, value)!
      return object[field][index]
    }) as DirectorVector3
  }
  if (patch.fov !== undefined && object.animation.fov?.length) {
    animation = writeProperty(animation, 'fov', time, patch.fov)!
    result.fov = object.fov
  }
  return { ...result, animation }
}
