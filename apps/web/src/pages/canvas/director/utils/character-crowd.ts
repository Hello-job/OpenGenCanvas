import type {
  DirectorCharacterBodyType,
  DirectorSceneObject,
  DirectorVector3,
} from '@/types/director'
import { getGroundedLabelY } from '@/pages/canvas/director/procedural-character/body-types'
import { getUe4GroundedLabelY } from '@/pages/canvas/director/utils/ue4-mannequin-rig'

export const DEFAULT_DIRECTOR_CROWD_ROWS = 3
export const DEFAULT_DIRECTOR_CROWD_COLUMNS = 3
export const DEFAULT_DIRECTOR_CROWD_SPACING = 1.2
export const MIN_DIRECTOR_CROWD_GRID_SIZE = 1
export const MAX_DIRECTOR_CROWD_GRID_SIZE = 12
export const MIN_DIRECTOR_CROWD_SPACING = 0.1
export const MAX_DIRECTOR_CROWD_SPACING = 10

export type DirectorCharacterCrowdInput = {
  rows: number
  columns: number
  spacing: number
  bodyType?: DirectorCharacterBodyType
}

export type NormalizedDirectorCharacterCrowdInput = Required<DirectorCharacterCrowdInput>

function roundCoordinate(value: number) {
  return Number(value.toFixed(4))
}

function clampGridSize(value: number) {
  if (!Number.isFinite(value)) return MIN_DIRECTOR_CROWD_GRID_SIZE
  return Math.min(
    MAX_DIRECTOR_CROWD_GRID_SIZE,
    Math.max(MIN_DIRECTOR_CROWD_GRID_SIZE, Math.round(value)),
  )
}

function clampSpacing(value: number) {
  if (!Number.isFinite(value)) return DEFAULT_DIRECTOR_CROWD_SPACING
  return Math.min(
    MAX_DIRECTOR_CROWD_SPACING,
    Math.max(MIN_DIRECTOR_CROWD_SPACING, Number(value.toFixed(2))),
  )
}

export function normalizeDirectorCharacterCrowdInput(
  input: DirectorCharacterCrowdInput,
): NormalizedDirectorCharacterCrowdInput {
  return {
    rows: clampGridSize(input.rows),
    columns: clampGridSize(input.columns),
    spacing: clampSpacing(input.spacing),
    bodyType: input.bodyType ?? 'mannequin',
  }
}

export function getDirectorCharacterCrowdPositions(
  input: DirectorCharacterCrowdInput,
): DirectorVector3[] {
  const { rows, columns, spacing } = normalizeDirectorCharacterCrowdInput(input)
  const xOffset = ((columns - 1) * spacing) / 2
  const zOffset = ((rows - 1) * spacing) / 2
  const positions: DirectorVector3[] = []

  for (let rowIndex = 0; rowIndex < rows; rowIndex += 1) {
    for (let columnIndex = 0; columnIndex < columns; columnIndex += 1) {
      positions.push([
        Number((columnIndex * spacing - xOffset).toFixed(4)),
        0,
        Number((rowIndex * spacing - zOffset).toFixed(4)),
      ])
    }
  }

  return positions
}

export function getDirectorCharacterCrowdOffset(
  objects: readonly DirectorSceneObject[],
  spacing: number,
): DirectorVector3 {
  const { spacing: normalizedSpacing } = normalizeDirectorCharacterCrowdInput({
    rows: 1,
    columns: 1,
    spacing,
  })
  const characterPositions = objects
    .filter((object) => object.kind === 'character')
    .map((object) => object.position)
  const maxZ = characterPositions.length
    ? Math.max(...characterPositions.map((position) => position[2]))
    : 0

  return [0, 0, Number((maxZ + normalizedSpacing * 2).toFixed(4))]
}

function getCharacterWaistOffset(object: DirectorSceneObject) {
  const height =
    object.characterModelId === 'procedural'
      ? getGroundedLabelY(object.characterBodyType)
      : getUe4GroundedLabelY(object.characterBodyType)

  return height * 0.5 * object.scale[1]
}

export function getDirectorCharacterCrowdPivot(
  objects: readonly DirectorSceneObject[],
): DirectorVector3 | null {
  if (objects.length === 0) return null

  const center = objects.reduce<DirectorVector3>(
    (sum, object) =>
      [
        sum[0] + object.position[0],
        sum[1] + object.position[1],
        sum[2] + object.position[2],
      ] as DirectorVector3,
    [0, 0, 0] as DirectorVector3,
  )
  const basePosition: DirectorVector3 = [
    center[0] / objects.length,
    center[1] / objects.length,
    center[2] / objects.length,
  ]
  const centerCharacter = objects.reduce((closest, object) => {
    const closestDistance = Math.hypot(
      closest.position[0] - basePosition[0],
      closest.position[2] - basePosition[2],
    )
    const objectDistance = Math.hypot(
      object.position[0] - basePosition[0],
      object.position[2] - basePosition[2],
    )
    return objectDistance < closestDistance ? object : closest
  })

  return [
    roundCoordinate(basePosition[0]),
    roundCoordinate(basePosition[1] + getCharacterWaistOffset(centerCharacter)),
    roundCoordinate(basePosition[2]),
  ]
}

export function moveDirectorCharacterCrowd(
  objects: readonly DirectorSceneObject[],
  crowdId: string,
  nextPivot: DirectorVector3,
): DirectorSceneObject[] {
  const crowd = objects.filter((object) => object.crowdId === crowdId)
  const currentPivot = getDirectorCharacterCrowdPivot(crowd)
  if (!currentPivot) return [...objects]

  const delta: DirectorVector3 = [
    nextPivot[0] - currentPivot[0],
    nextPivot[1] - currentPivot[1],
    nextPivot[2] - currentPivot[2],
  ]

  return objects.map((object) =>
    object.crowdId === crowdId
      ? {
          ...object,
          position: [
            roundCoordinate(object.position[0] + delta[0]),
            roundCoordinate(object.position[1] + delta[1]),
            roundCoordinate(object.position[2] + delta[2]),
          ],
        }
      : object,
  )
}
