import type {
  DirectorCharacterMotionPath,
  DirectorCharacterRoutePoint,
  DirectorSceneObject,
} from '@/types/director'
import {
  normalizeCharacterMotionPath,
  retimeCharacterRoutePoints,
} from '@/pages/canvas/director/utils/character-route'
import { translateDirectorPathPositions } from '@/pages/canvas/director/utils/path-center'

type RouteMutationResult = {
  objects: DirectorSceneObject[]
  pointId: string
  pointTime: number
}

function createRoutePoint(
  character: DirectorSceneObject,
  id: string,
  index: number,
  position: DirectorSceneObject['position'],
  rotation: DirectorSceneObject['rotation'] = character.rotation,
): DirectorCharacterRoutePoint {
  return {
    id,
    time: index === 0 ? 0 : 1,
    position,
    rotation: [...rotation],
    actionId: 'walk-cycle',
    facingMode: 'path',
    pointBehavior: 'pass',
    holdSeconds: 0,
    holdAction: 'current',
    holdActionId: 'none',
  }
}

function replaceCharacterPath(
  objects: DirectorSceneObject[],
  characterId: string,
  motionPath: DirectorCharacterMotionPath,
) {
  return objects.map((object) => (object.id === characterId ? { ...object, motionPath } : object))
}

export function addCharacterRoutePointMutation(
  objects: DirectorSceneObject[],
  characterId: string,
  createId: () => string,
): RouteMutationResult | null {
  const character = objects.find(
    (object) => object.id === characterId && object.kind === 'character',
  )
  if (!character) return null
  const path = normalizeCharacterMotionPath(character.motionPath, character)
  const last = path.keyframes[path.keyframes.length - 1]
  const previous = path.keyframes[path.keyframes.length - 2]
  const direction =
    last && previous
      ? ([
          last.position[0] - previous.position[0],
          last.position[2] - previous.position[2],
        ] as const)
      : ([
          Math.sin(last?.rotation[1] ?? character.rotation[1]),
          Math.cos(last?.rotation[1] ?? character.rotation[1]),
        ] as const)
  const directionLength = Math.hypot(direction[0], direction[1]) || 1
  const position: DirectorSceneObject['position'] = last
    ? [
        last.position[0] + (direction[0] / directionLength) * 1.5,
        last.position[1],
        last.position[2] + (direction[1] / directionLength) * 1.5,
      ]
    : [...character.position]
  const point = createRoutePoint(
    character,
    createId(),
    path.keyframes.length,
    position,
    last?.rotation ?? character.rotation,
  )
  const keyframes = retimeCharacterRoutePoints([...path.keyframes, point])
  return {
    objects: replaceCharacterPath(objects, characterId, {
      ...path,
      keyframes,
    }),
    pointId: point.id,
    pointTime: keyframes.find((keyframe) => keyframe.id === point.id)?.time ?? 0,
  }
}

export function insertCharacterRoutePointMutation(
  objects: DirectorSceneObject[],
  characterId: string,
  pointId: string,
  createId: () => string,
): RouteMutationResult | null {
  const character = objects.find(
    (object) => object.id === characterId && object.kind === 'character',
  )
  if (!character) return null
  const path = normalizeCharacterMotionPath(character.motionPath, character)
  const index = path.keyframes.findIndex((point) => point.id === pointId)
  if (index < 0 || index >= path.keyframes.length - 1) return null
  const current = path.keyframes[index]
  const next = path.keyframes[index + 1]
  const point = createRoutePoint(character, createId(), index + 1, [
    (current.position[0] + next.position[0]) / 2,
    (current.position[1] + next.position[1]) / 2,
    (current.position[2] + next.position[2]) / 2,
  ])
  const keyframes = retimeCharacterRoutePoints([
    ...path.keyframes.slice(0, index + 1),
    point,
    ...path.keyframes.slice(index + 1),
  ])
  return {
    objects: replaceCharacterPath(objects, characterId, {
      ...path,
      interpolation: 'smooth',
      keyframes,
    }),
    pointId: point.id,
    pointTime: keyframes.find((keyframe) => keyframe.id === point.id)?.time ?? 0,
  }
}

export function replaceCharacterRoutePointsMutation(
  objects: DirectorSceneObject[],
  characterId: string,
  positions: DirectorSceneObject['position'][],
  createId: () => string,
): RouteMutationResult | null {
  const character = objects.find(
    (object) => object.id === characterId && object.kind === 'character',
  )
  if (!character || positions.length < 2) return null
  const path = normalizeCharacterMotionPath(character.motionPath, character)
  const keyframes = retimeCharacterRoutePoints(
    positions.map((position, index) =>
      createRoutePoint(character, createId(), index, [...position]),
    ),
  )
  const lastPoint = keyframes.at(-1)
  if (!lastPoint) return null
  return {
    objects: replaceCharacterPath(objects, characterId, {
      ...path,
      interpolation: 'smooth',
      keyframes,
    }),
    pointId: lastPoint.id,
    pointTime: lastPoint.time,
  }
}

export function updateCharacterMotionPathMutation(
  objects: DirectorSceneObject[],
  characterId: string,
  patch: Partial<DirectorCharacterMotionPath>,
) {
  return objects.map((object) => {
    if (object.id !== characterId || object.kind !== 'character') return object
    const motionPath = normalizeCharacterMotionPath(object.motionPath, object)
    return { ...object, motionPath: { ...motionPath, ...patch } }
  })
}

export function updateCharacterRoutePointMutation(
  objects: DirectorSceneObject[],
  characterId: string,
  pointId: string,
  patch: Partial<DirectorCharacterRoutePoint>,
) {
  return objects.map((object) => {
    if (object.id !== characterId || object.kind !== 'character') return object
    const path = normalizeCharacterMotionPath(object.motionPath, object)
    const keyframes = path.keyframes
      .map((point) => (point.id === pointId ? { ...point, ...patch } : point))
      .sort((left, right) => left.time - right.time)
    return { ...object, motionPath: { ...path, keyframes } }
  })
}

export function moveCharacterRouteMutation(
  objects: DirectorSceneObject[],
  characterId: string,
  center: DirectorSceneObject['position'],
) {
  return objects.map((object) => {
    if (object.id !== characterId || object.kind !== 'character') return object
    const path = normalizeCharacterMotionPath(object.motionPath, object)
    const positions = translateDirectorPathPositions(
      path.keyframes.map((point) => point.position),
      center,
    )
    return {
      ...object,
      motionPath: {
        ...path,
        keyframes: path.keyframes.map((point, index) => ({
          ...point,
          position: positions[index] ?? point.position,
        })),
      },
    }
  })
}

export function removeCharacterRoutePointMutation(
  objects: DirectorSceneObject[],
  characterId: string,
  pointId: string,
) {
  return objects.map((object) => {
    if (object.id !== characterId || object.kind !== 'character') return object
    const path = normalizeCharacterMotionPath(object.motionPath, object)
    return {
      ...object,
      motionPath: {
        ...path,
        keyframes: retimeCharacterRoutePoints(
          path.keyframes.filter((point) => point.id !== pointId),
        ),
      },
    }
  })
}
