import type { DirectorVector3 } from '@/types/director'

export function getDirectorPathCenter(positions: readonly DirectorVector3[]): DirectorVector3 {
  if (positions.length === 0) return [0, 0, 0]
  const total = positions.reduce<DirectorVector3>(
    (sum, position) => [sum[0] + position[0], sum[1] + position[1], sum[2] + position[2]],
    [0, 0, 0],
  )
  return total.map((value) => value / positions.length) as DirectorVector3
}

export function translateDirectorPathPositions(
  positions: readonly DirectorVector3[],
  nextCenter: DirectorVector3,
) {
  const center = getDirectorPathCenter(positions)
  const offset: DirectorVector3 = [
    nextCenter[0] - center[0],
    nextCenter[1] - center[1],
    nextCenter[2] - center[2],
  ]
  return positions.map((position): DirectorVector3 => [
    position[0] + offset[0],
    position[1] + offset[1],
    position[2] + offset[2],
  ])
}
