import { mediaReferenceMessages } from '@/i18n/messages/media-references'
import { useState } from 'react'
import { Film, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { VisualAssetLibraryDialog } from '@/components/platform/visual-asset-library-dialog'
import type { components } from '@opengencanvas/contracts'

type VideoAsset = components['schemas']['VideoAsset']
export function VideoReference({
  userId,
  scopeId,
  compact = false,
  confirmSelection = false,
  value,
  onChange,
  disabled,
}: {
  userId: string
  scopeId: string
  confirmSelection?: boolean
  compact?: boolean
  value?: VideoAsset
  onChange: (value?: VideoAsset) => void
  disabled: boolean
}) {
  const [open, setOpen] = useState(false)
  return (
    <section className="space-y-3" aria-label={mediaReferenceMessages.referenceVideo}>
      {!compact && (
        <span className="block text-muted-foreground">{mediaReferenceMessages.referenceVideo}</span>
      )}
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant={compact ? 'secondary' : 'ghost'}
          disabled={disabled}
          onClick={() => setOpen(true)}
          aria-label={
            compact
              ? mediaReferenceMessages.chooseFromLibrary
              : mediaReferenceMessages.chooseReferenceVideo
          }
          className={
            compact
              ? 'h-9'
              : 'h-16 min-w-16 flex-1 overflow-hidden rounded-lg border border-dashed border-border bg-surface-dim p-0'
          }
        >
          {compact ? (
            <>
              <Film className="size-3.5" />
              {mediaReferenceMessages.chooseFromLibrary}
            </>
          ) : value ? (
            <video
              src={value.url}
              preload="metadata"
              muted
              playsInline
              className="h-16 w-full object-contain"
              aria-label={mediaReferenceMessages.referenceVideo}
            />
          ) : (
            <Film className="size-3.5" />
          )}
        </Button>
        {value && (
          <IconButton
            aria-label={mediaReferenceMessages.removeVideo}
            disabled={disabled}
            onClick={() => onChange(undefined)}
          >
            <X />
          </IconButton>
        )}
      </div>
      <VideoLibraryDialog
        confirmSelection={confirmSelection}
        open={open}
        onOpenChange={setOpen}
        scopeId={scopeId}
        userId={userId}
        disabled={disabled}
        onPick={onChange}
      />
    </section>
  )
}

export function VideoLibraryDialog(props: {
  open: boolean
  onOpenChange: (value: boolean) => void
  userId: string
  scopeId: string
  disabled: boolean
  confirmSelection?: boolean
  onPick: (asset: VideoAsset) => void
}) {
  return (
    <VisualAssetLibraryDialog
      {...props}
      onPick={(item) => {
        if (item.kind === 'video') props.onPick(item.asset)
      }}
    />
  )
}
