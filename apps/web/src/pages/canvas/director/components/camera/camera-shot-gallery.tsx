import { Camera } from 'lucide-react'
import { useMemo, useState } from 'react'

import { DirectorCameraShotCard } from '@/pages/canvas/director/components/camera/camera-shot-card'
import { DirectorCameraShotPreview } from '@/pages/canvas/director/components/camera/camera-shot-preview'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import type { DirectorCameraShot } from '@/types/director'

type DirectorCameraShotGalleryProps = {
  cameraId?: string
  onSendToCanvas: (shotId: string) => Promise<boolean>
}

export function DirectorCameraShotGallery({
  cameraId,
  onSendToCanvas,
}: DirectorCameraShotGalleryProps) {
  const [previewShot, setPreviewShot] = useState<DirectorCameraShot | null>(null)
  const cameraShots = useDirectorDeskSessionStore((state) => state.project?.cameraShots)
  const removeCameraShot = useDirectorDeskSessionStore((state) => state.removeCameraShot)
  const shots = useMemo(
    () =>
      (cameraShots ?? [])
        .filter((shot) => !cameraId || shot.cameraId === cameraId)
        .reverse()
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    [cameraId, cameraShots],
  )

  return (
    <section className="space-y-3 border-t border-line pt-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-contrast">相机截图</h3>
        {shots.length > 0 ? (
          <span className="text-sm text-contrast/32 tabular-nums light:text-muted-foreground">
            {shots.length}
          </span>
        ) : null}
      </div>
      {shots.length > 0 ? (
        <div className="grid grid-cols-2 gap-2.5">
          {shots.map((shot) => (
            <DirectorCameraShotCard
              key={shot.id}
              shot={shot}
              onDelete={() => removeCameraShot(shot.id)}
              onPreview={() => setPreviewShot(shot)}
              onSendToCanvas={() => onSendToCanvas(shot.id)}
            />
          ))}
        </div>
      ) : (
        <div className="flex min-h-24 flex-col items-center justify-center rounded-xl border border-dashed border-border bg-black/10 px-4 text-center">
          <Camera className="size-12 text-muted-foreground" aria-hidden />
        </div>
      )}
      <DirectorCameraShotPreview
        shot={previewShot}
        onOpenChange={(open) => {
          if (!open) setPreviewShot(null)
        }}
      />
    </section>
  )
}
