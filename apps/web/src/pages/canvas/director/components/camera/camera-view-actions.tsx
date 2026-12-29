import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { canvasMessages } from '@/i18n/messages/canvas'
import { useDirectorDeskSessionStore } from '../../store/director-session'

export function CameraViewActions() {
  const copy = canvasMessages.directorDesk.camera
  const visible = useDirectorDeskSessionStore((s) => !!s.cameraViewDraft && !s.motionPlaying)
  if (!visible) return null
  return (
    <div
      className="absolute top-0 left-0 z-20 flex w-max max-w-[calc(100%-0.5rem)] flex-wrap items-center justify-center gap-1 rounded-xl border border-border bg-panel p-2 text-sm shadow-panel sm:gap-2"
      style={{
        // 居中贴住取景框下沿，拖到视口边缘时让整条操作栏仍可点击。
        translate:
          'clamp(0.25rem, calc(var(--frame-left) + var(--frame-width) / 2 - 50%), calc(100cqw - 100% - 0.25rem)) min(calc(var(--frame-top) + var(--frame-height) + 0.25rem), calc(100cqh - 100% - 0.25rem))',
      }}
    >
      <span role="status" className="px-1 sm:px-2">
        {copy.cameraViewChanged}
      </span>
      <Button
        size="sm"
        variant="ghost"
        className="h-7 rounded-control bg-field px-3 text-contrast hover:bg-accent"
        onClick={() => useDirectorDeskSessionStore.getState().resetCameraView()}
      >
        {copy.resetView}
      </Button>
      <Button
        size="sm"
        className="h-7 rounded-control px-3"
        onClick={() => useDirectorDeskSessionStore.getState().saveCameraView()}
      >
        {copy.applyCameraView}
      </Button>
    </div>
  )
}
