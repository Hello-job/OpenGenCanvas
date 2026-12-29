import { CanvasPreviewImage } from '@/pages/canvas/components/canvas-preview-image'
import { useState } from 'react'
import { ImageOff, Music2 } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import type { MediaAsset } from '@/types/media'
import { canvasMessages } from '@/i18n/messages/canvas'
import { HistoryVideo } from './history-video'

const t = canvasMessages.nodeHistory

export function HistoryMedia({
  asset,
  active,
  label,
  onSelect,
}: {
  asset: MediaAsset
  active: boolean
  label: string
  onSelect: () => void
}) {
  const [failed, setFailed] = useState(false)
  if (asset.contentType === 'video/mp4')
    return <HistoryVideo asset={asset} active={active} label={label} onSelect={onSelect} />
  if (failed)
    return (
      <div className="flex h-48 w-80 flex-col items-center justify-center gap-3 text-muted-foreground">
        <ImageOff className="h-6 w-6" aria-hidden />
        <span className="text-sm">{t.mediaError}</span>
      </div>
    )
  return (
    <Button
      variant="ghost"
      className="group h-full w-full rounded-control p-0 hover:bg-transparent focus-visible:ring-0 active:bg-transparent"
      aria-label={label}
      aria-pressed={active}
      onClick={onSelect}
    >
      {asset.contentType.startsWith('image/') ? (
        <CanvasPreviewImage
          asset={asset}
          alt={label}
          referrerPolicy="no-referrer"
          draggable={false}
          loading="lazy"
          onError={() => setFailed(true)}
          className="pointer-events-auto h-auto max-h-full w-auto max-w-full rounded-control border border-border object-contain shadow-panel group-focus-visible:ring-2 group-focus-visible:ring-ring/50"
        />
      ) : (
        <span className="pointer-events-auto grid h-48 w-80 max-w-full place-items-center rounded-control bg-secondary group-focus-visible:ring-2 group-focus-visible:ring-ring/50">
          <Music2 className="h-16 w-16" aria-hidden />
        </span>
      )}
    </Button>
  )
}
