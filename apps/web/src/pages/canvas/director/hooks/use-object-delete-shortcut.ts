import { useEffect } from 'react'

import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { resolveDirectorDeleteTarget } from '@/pages/canvas/director/utils/delete-target'

import { isDirectorShortcutTarget } from '@/pages/canvas/director/utils/pilot-input'

export function useDirectorObjectDeleteShortcut() {
  const project = useDirectorDeskSessionStore((state) => state.project)
  const selectedObjectId = useDirectorDeskSessionStore((state) => state.selectedObjectId)
  const selectedRoutePointId = useDirectorDeskSessionStore((state) => state.selectedRoutePointId)
  const selectedCharacterPathId = useDirectorDeskSessionStore(
    (state) => state.selectedCharacterPathId,
  )
  const selectedTimelineClipId = useDirectorDeskSessionStore(
    (state) => state.selectedTimelineClipId,
  )
  const removeObject = useDirectorDeskSessionStore((state) => state.removeObject)
  const removeRoutePoint = useDirectorDeskSessionStore((state) => state.removeCharacterRoutePoint)
  const removeCharacterPath = useDirectorDeskSessionStore(
    (state) => state.removeCharacterMotionPath,
  )
  const removeTimelineClip = useDirectorDeskSessionStore((state) => state.removeTimelineClip)
  const deleteTarget = resolveDirectorDeleteTarget({
    project,
    selectedCharacterPathId,
    selectedObjectId,
    selectedRoutePointId,
    selectedTimelineClipId,
  })

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        (event.key !== 'Delete' && event.key !== 'Backspace') ||
        !isDirectorShortcutTarget(event) ||
        !deleteTarget ||
        (useDirectorDeskSessionStore.getState().viewMode === 'camera' &&
          deleteTarget.kind !== 'timeline-clip') ||
        !useDirectorDeskSessionStore.getState().editable
      ) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      if (deleteTarget?.kind === 'route-point') {
        removeRoutePoint(deleteTarget.characterId, deleteTarget.pointId)
      } else if (deleteTarget?.kind === 'character-path') {
        removeCharacterPath(deleteTarget.characterId)
      } else if (deleteTarget?.kind === 'timeline-clip') {
        removeTimelineClip(deleteTarget.clipId)
      } else if (deleteTarget?.kind === 'object') {
        removeObject(deleteTarget.objectId)
      }
    }

    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [deleteTarget, removeCharacterPath, removeObject, removeRoutePoint, removeTimelineClip])
}
