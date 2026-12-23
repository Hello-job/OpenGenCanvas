import { Dialog, DialogContent, DialogTitle } from '@/pages/canvas/director/components/dialog'
import type { DirectorCameraShot } from '@/types/director'

type DirectorCameraShotPreviewProps = {
  onOpenChange: (open: boolean) => void
  shot: DirectorCameraShot | null
}

export function DirectorCameraShotPreview({ onOpenChange, shot }: DirectorCameraShotPreviewProps) {
  return (
    <Dialog open={Boolean(shot)} onOpenChange={onOpenChange}>
      <DialogContent className="z-[180] max-h-[calc(100vh-3rem)] max-w-5xl border-border bg-background p-3">
        <DialogTitle className="sr-only">
          {shot ? `放大查看 ${shot.name}` : '放大查看相机截图'}
        </DialogTitle>
        {shot ? (
          <img
            src={shot.url}
            alt={shot.name}
            className="max-h-[calc(100vh-4.5rem)] w-full rounded-md object-contain"
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
