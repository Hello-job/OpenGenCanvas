import type {
  DirectorCharacterActionId,
  DirectorCharacterMotionPath,
  DirectorCharacterRoutePoint,
  DirectorSceneObject,
  DirectorVector3,
} from '@/types/director'

export const defaultCharacterMotionPath: DirectorCharacterMotionPath = {
  interpolation: 'smooth',
  speedMode: 'uniform',
  keyframes: [],
}

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value))

const finite = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

const vector = (value: unknown, fallback: DirectorVector3): DirectorVector3 =>
  Array.isArray(value) && value.length === 3
    ? [finite(value[0], fallback[0]), finite(value[1], fallback[1]), finite(value[2], fallback[2])]
    : [...fallback]

export function normalizeCharacterMotionPath(
  path: DirectorCharacterMotionPath | undefined,
  object: DirectorSceneObject,
): DirectorCharacterMotionPath {
  const keyframes = Array.isArray(path?.keyframes)
    ? path.keyframes
        .map((point, index): DirectorCharacterRoutePoint => ({
          id: point.id || `${object.id}-route-${index + 1}`,
          time: clamp(finite(point.time, index)),
          position: vector(point.position, object.position),
          rotation: vector(point.rotation, object.rotation),
          actionId: point.actionId ?? 'walk-cycle',
          facingMode: point.facingMode === 'manual' ? 'manual' : 'path',
          pointBehavior: point.pointBehavior === 'hold' ? 'hold' : 'pass',
          holdSeconds: Math.max(0, finite(point.holdSeconds, 0)),
          holdAction:
            point.holdAction === 'stand' || point.holdAction === 'custom'
              ? point.holdAction
              : 'current',
          holdActionId: point.holdActionId ?? 'none',
        }))
        .sort((left, right) => left.time - right.time)
    : []

  return {
    interpolation: path?.interpolation === 'linear' ? 'linear' : 'smooth',
    speedMode:
      path?.speedMode === 'soft' || path?.speedMode === 'custom' ? path.speedMode : 'uniform',
    ...(typeof path?.start === 'number' && Number.isFinite(path.start)
      ? { start: Math.max(0, path.start) }
      : {}),
    ...(typeof path?.duration === 'number' && Number.isFinite(path.duration)
      ? { duration: Math.max(0.2, path.duration) }
      : {}),
    keyframes,
  }
}

export function retimeCharacterRoutePoints(keyframes: DirectorCharacterRoutePoint[]) {
  if (keyframes.length <= 1) {
    return keyframes.map((point) => ({ ...point, time: 0 }))
  }
  return keyframes.map((point, index) => ({
    ...point,
    time: index / (keyframes.length - 1),
  }))
}

const pointDistance = (left: DirectorCharacterRoutePoint, right: DirectorCharacterRoutePoint) =>
  Math.hypot(
    right.position[0] - left.position[0],
    right.position[1] - left.position[1],
    right.position[2] - left.position[2],
  )

export type DirectorRouteTiming = {
  arrivals: number[]
  departures: number[]
}

export function getCharacterRouteTiming(
  path: DirectorCharacterMotionPath,
  duration: number,
): DirectorRouteTiming {
  const safeDuration = Math.max(0.1, duration)
  if (path.keyframes.length === 0) return { arrivals: [], departures: [] }

  if (path.speedMode === 'custom') {
    const arrivals = path.keyframes.map((point) => point.time * safeDuration)
    const departures = arrivals.map((arrival, index) =>
      Math.min(
        index < arrivals.length - 1 ? arrivals[index + 1] : safeDuration,
        arrival +
          (path.keyframes[index].pointBehavior === 'hold' ? path.keyframes[index].holdSeconds : 0),
      ),
    )
    return { arrivals, departures }
  }

  const segmentLengths = path.keyframes
    .slice(0, -1)
    .map((point, index) => pointDistance(point, path.keyframes[index + 1]))
  const totalDistance = segmentLengths.reduce((sum, value) => sum + value, 0)
  const holds = path.keyframes.map((point, index) =>
    index < path.keyframes.length - 1 && point.pointBehavior === 'hold' ? point.holdSeconds : 0,
  )
  const totalHold = Math.min(
    safeDuration,
    holds.reduce((sum, value) => sum + value, 0),
  )
  const movingDuration = Math.max(0, safeDuration - totalHold)
  const arrivals = [0]
  const departures = [Math.min(safeDuration, holds[0])]
  let elapsedDistance = 0
  let elapsedHold = holds[0]

  for (let index = 1; index < path.keyframes.length; index += 1) {
    elapsedDistance += segmentLengths[index - 1] ?? 0
    const distanceProgress =
      totalDistance > 0 ? elapsedDistance / totalDistance : index / (path.keyframes.length - 1)
    const arrival = Math.min(safeDuration, distanceProgress * movingDuration + elapsedHold)
    arrivals.push(arrival)
    elapsedHold += holds[index] ?? 0
    departures.push(Math.min(safeDuration, arrival + (holds[index] ?? 0)))
  }
  arrivals[arrivals.length - 1] = safeDuration
  departures[departures.length - 1] = safeDuration
  return { arrivals, departures }
}

const lerp = (left: number, right: number, progress: number) => left + (right - left) * progress

function lerpAngle(left: number, right: number, progress: number) {
  let delta = (right - left) % (Math.PI * 2)
  if (delta > Math.PI) delta -= Math.PI * 2
  if (delta < -Math.PI) delta += Math.PI * 2
  return left + delta * progress
}

function cubicBezier(
  from: number,
  fromControl: number,
  toControl: number,
  to: number,
  progress: number,
) {
  const inverse = 1 - progress
  return (
    inverse * inverse * inverse * from +
    3 * inverse * inverse * progress * fromControl +
    3 * inverse * progress * progress * toControl +
    progress * progress * progress * to
  )
}

function interpolatePosition(
  points: DirectorCharacterRoutePoint[],
  segment: number,
  progress: number,
  smooth: boolean,
): DirectorVector3 {
  const from = points[segment]
  const to = points[Math.min(points.length - 1, segment + 1)]
  if (!smooth || points.length < 3) {
    return from.position.map((value, axis) =>
      lerp(value, to.position[axis], progress),
    ) as DirectorVector3
  }
  const before = points[Math.max(0, segment - 1)]
  const after = points[Math.min(points.length - 1, segment + 2)]
  return from.position.map((value, axis) => {
    const target = to.position[axis]
    return cubicBezier(
      value,
      value + (target - before.position[axis]) / 6,
      target - (after.position[axis] - value) / 6,
      target,
      progress,
    )
  }) as DirectorVector3
}

function resolveSegment(path: DirectorCharacterMotionPath, progress: number, duration: number) {
  const time = clamp(progress) * duration
  const timing = getCharacterRouteTiming(path, duration)
  let segment = 0
  for (let index = 0; index < path.keyframes.length - 1; index += 1) {
    if (time >= timing.arrivals[index] && time <= timing.departures[index]) {
      return { segment: index, local: 0, holdingPointIndex: index }
    }
    if (time <= timing.arrivals[index + 1]) {
      const local = clamp(
        (time - timing.departures[index]) /
          Math.max(0.001, timing.arrivals[index + 1] - timing.departures[index]),
      )
      return {
        segment: index,
        local: path.speedMode === 'soft' ? local * local * (3 - 2 * local) : local,
        holdingPointIndex: null,
      }
    }
    segment = index
  }
  return {
    segment: Math.min(segment + 1, path.keyframes.length - 2),
    local: 1,
    holdingPointIndex: null,
  }
}

function holdAction(point: DirectorCharacterRoutePoint) {
  if (point.holdAction === 'stand') return 'none'
  if (point.holdAction === 'custom') return point.holdActionId ?? 'none'
  return point.actionId ?? 'walk-cycle'
}

export type DirectorCharacterRouteSample = {
  actionId: DirectorCharacterActionId
  activePointIndex: number
  position: DirectorVector3
  rotation: DirectorVector3
}

export function sampleCharacterRoute(
  path: DirectorCharacterMotionPath,
  progress: number,
  duration: number,
): DirectorCharacterRouteSample | null {
  if (path.keyframes.length === 0) return null
  if (path.keyframes.length === 1) {
    const point = path.keyframes[0]
    return {
      actionId: point.actionId ?? 'none',
      activePointIndex: 0,
      position: [...point.position],
      rotation: [...point.rotation],
    }
  }

  const sample = resolveSegment(path, progress, duration)
  const from = path.keyframes[sample.segment]
  const to = path.keyframes[sample.segment + 1]
  const position = interpolatePosition(
    path.keyframes,
    sample.segment,
    sample.local,
    path.interpolation === 'smooth',
  )
  const rotation = from.rotation.map((value, axis) =>
    lerpAngle(value, to.rotation[axis], sample.local),
  ) as DirectorVector3

  if (from.facingMode === 'path') {
    const ahead = interpolatePosition(
      path.keyframes,
      sample.segment,
      Math.min(1, sample.local + 0.005),
      path.interpolation === 'smooth',
    )
    const deltaX = ahead[0] - position[0]
    const deltaZ = ahead[2] - position[2]
    if (Math.hypot(deltaX, deltaZ) > 0.00001) {
      rotation[1] = Math.atan2(deltaX, deltaZ)
    }
  }

  const holdingPoint =
    sample.holdingPointIndex == null ? null : path.keyframes[sample.holdingPointIndex]
  return {
    actionId: holdingPoint ? holdAction(holdingPoint) : (from.actionId ?? 'walk-cycle'),
    activePointIndex: sample.holdingPointIndex ?? sample.segment,
    position,
    rotation,
  }
}

export function getCharacterRoutePolyline(
  path: DirectorCharacterMotionPath,
  duration: number,
  count = 80,
) {
  if (path.keyframes.length < 2) {
    return path.keyframes.map((point) => point.position)
  }
  return Array.from(
    { length: count },
    (_, index) => sampleCharacterRoute(path, index / (count - 1), duration)?.position,
  ).filter((point): point is DirectorVector3 => Boolean(point))
}
