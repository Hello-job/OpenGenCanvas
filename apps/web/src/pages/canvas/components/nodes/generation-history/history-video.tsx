import { useEffect, useRef, useState } from 'react'
import { Play, ImageOff } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { canvasMessages } from '@/i18n/messages/canvas'
import type { MediaAsset } from '@/types/media'

const t = canvasMessages.nodeHistory

export function HistoryVideo({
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
  const videoRef = useRef<HTMLVideoElement>(null)
  const [failed, setFailed] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    const video = videoRef.current
    return () => video?.pause()
  }, [active, asset.url])
  if (!active) {
    return (
      <Button
        variant="ghost"
        className="group h-full w-full p-0 hover:bg-transparent focus-visible:ring-0 active:bg-transparent"
        aria-label={label}
        aria-pressed={false}
        onClick={onSelect}
      >
        <span className="pointer-events-auto grid h-48 w-80 max-w-full place-items-center rounded-control bg-secondary group-focus-visible:ring-2 group-focus-visible:ring-ring/50">
          <Play className="h-8 w-8" aria-hidden />
        </span>
      </Button>
    )
  }
  if (failed)
    return (
      <div className="flex h-48 w-80 flex-col items-center justify-center gap-3 text-muted-foreground">
        <ImageOff className="h-6 w-6" aria-hidden />
        <span className="text-sm">{t.mediaError}</span>
      </div>
    )
  return (
    // oxlint-disable-next-line jsx-a11y/media-has-caption -- Generated video has no supplied captions.
    <video
      ref={videoRef}
      controls={hovered || focused}
      tabIndex={0}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onTouchStart={() => setHovered(true)}
      playsInline
      src={asset.url}
      width={asset.width}
      height={asset.height}
      preload="metadata"
      className="pointer-events-auto h-auto max-h-full w-auto max-w-full rounded-control border border-border object-contain shadow-panel"
      aria-label={label}
      onError={() => setFailed(true)}
      onKeyDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => {
        // Native playback controls own their scrub/volume gestures; dragging the
        // picture area still moves the carousel.
        if (event.clientY >= event.currentTarget.getBoundingClientRect().bottom - 56)
          event.stopPropagation()
      }}
    />
  )
}
