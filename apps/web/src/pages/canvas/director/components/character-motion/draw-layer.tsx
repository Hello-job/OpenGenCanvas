import { DirectorPathDrawSurface } from '@/pages/canvas/director/components/path-draw-surface'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

export function DirectorCharacterPathDrawLayer() {
  const draft = useDirectorDeskSessionStore((state) => state.characterPathDraft)
  const addPoint = useDirectorDeskSessionStore((state) => state.addCharacterPathDraftPoint)
  const removeLastPoint = useDirectorDeskSessionStore(
    (state) => state.removeLastCharacterPathDraftPoint,
  )
  const finish = useDirectorDeskSessionStore((state) => state.finishCharacterPathDrawing)
  const cancel = useDirectorDeskSessionStore((state) => state.cancelCharacterPathDrawing)

  if (!draft) return null

  return (
    <DirectorPathDrawSurface
      color="#4ade80"
      height={draft.height}
      points={draft.points}
      onAddPoint={addPoint}
      onCancel={cancel}
      onFinish={finish}
      onRemoveLastPoint={removeLastPoint}
    />
  )
}
