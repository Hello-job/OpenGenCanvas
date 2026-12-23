import { DirectorPathDrawSurface } from '@/pages/canvas/director/components/path-draw-surface'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

export function DirectorCameraPathDrawLayer() {
  const draft = useDirectorDeskSessionStore((state) => state.cameraPathDraft)
  const addPoint = useDirectorDeskSessionStore((state) => state.addCameraPathDraftPoint)
  const removeLastPoint = useDirectorDeskSessionStore(
    (state) => state.removeLastCameraPathDraftPoint,
  )
  const finish = useDirectorDeskSessionStore((state) => state.finishCameraPathDrawing)
  const cancel = useDirectorDeskSessionStore((state) => state.cancelCameraPathDrawing)
  const setHeight = useDirectorDeskSessionStore((state) => state.setCameraPathDrawHeight)

  if (!draft) return null

  return (
    <DirectorPathDrawSurface
      color="#f472b6"
      height={draft.height}
      points={draft.points}
      onAddPoint={(point) => {
        const added = addPoint(point)
        if (added && draft.mode === 'preset') finish()
        return added
      }}
      onCancel={cancel}
      onFinish={finish}
      onHeightChange={setHeight}
      onRemoveLastPoint={removeLastPoint}
    />
  )
}
