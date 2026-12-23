import type { ThreeEvent } from '@react-three/fiber'

type DirectorPathPointerEvent = Pick<ThreeEvent<PointerEvent>, 'intersections' | 'object'>

export const DIRECTOR_PATH_HANDLE_USER_DATA = {
  directorPathHandle: true,
} as const

export function isFrontmostDirectorPathHandle(event: DirectorPathPointerEvent) {
  const frontmostHandle = event.intersections.find(
    (intersection) => intersection.object.userData.directorPathHandle === true,
  )
  return !frontmostHandle || frontmostHandle.object === event.object
}
