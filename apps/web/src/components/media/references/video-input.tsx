import { mediaReferenceMessages } from '@/i18n/messages/media-references'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useRef, useState } from 'react'
import type { VideoAsset } from '@/types/video-tool'
import type { useVideoInput } from '@/lib/media/hooks/use-video-input'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Upload, X } from 'lucide-react'
import { VideoReference } from './video-reference'
import { cn } from '@opengencanvas/ui/lib/utils'

export function VideoInput({
  userId,
  scopeId,
  asset,
  onChange,
  upload,
  disabled,
  label = mediaReferenceMessages.referenceVideo,
  entry = false,
  confirmSelection = false,
}: {
  userId: string
  scopeId: string
  asset?: VideoAsset
  onChange: (asset?: VideoAsset) => void
  upload: ReturnType<typeof useVideoInput>
  disabled: boolean
  label?: string
  confirmSelection?: boolean
  entry?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const [drag, setDrag] = useState(false)
  const locked = disabled || upload.busy
  return (
    <section aria-label={label} className="space-y-2">
      <label className={entry ? 'sr-only' : 'block'} htmlFor="video-reference-file">
        {label}
      </label>
      <div
        className={cn(
          'flex min-h-[150px] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-line bg-tool-fill p-3',
          entry && 'min-h-[245px] rounded-3xl bg-card',
          drag && 'border-ring',
        )}
        onDragOver={(e) => {
          if (!locked) {
            e.preventDefault()
            setDrag(true)
          }
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDrag(false)
          if (!locked && e.dataTransfer.files[0]) void upload.upload(e.dataTransfer.files[0])
        }}
      >
        {asset && (
          <div className="relative w-full">
            {/* Uploaded videos have no separate caption track in the asset contract. */}
            {/* oxlint-disable-next-line jsx-a11y/media-has-caption */}
            <video
              key={asset.id}
              aria-label={mediaReferenceMessages.selectedVideo}
              src={asset.url}
              controls
              playsInline
              className="mx-auto max-h-40 rounded-lg"
            />
            <IconButton
              aria-label={mediaReferenceMessages.removeVideo}
              disabled={locked}
              className="absolute top-1 right-1 bg-black/70 text-white"
              onClick={() => {
                upload.clearError()
                onChange(undefined)
              }}
            >
              <X />
            </IconButton>
          </div>
        )}
        {entry && <span className="mb-2 text-placeholder">{mediaReferenceMessages.dropFile}</span>}
        <div className="flex flex-wrap justify-center gap-2">
          <Button
            type="button"
            disabled={locked}
            variant="secondary"
            className="h-9"
            onClick={() => input.current?.click()}
          >
            <Upload className="size-3.5" />
            {upload.busy
              ? mediaReferenceMessages.uploadingProgress
              : mediaReferenceMessages.uploadFromDevice}
          </Button>
          <VideoReference
            confirmSelection={confirmSelection}
            compact
            disabled={locked}
            userId={userId}
            scopeId={scopeId}
            onChange={(v) => {
              upload.clearError()
              onChange(v)
            }}
          />
        </div>
      </div>
      <input
        id="video-reference-file"
        ref={input}
        type="file"
        accept="video/mp4,.mp4"
        disabled={locked}
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => {
          if (e.target.files?.[0]) void upload.upload(e.target.files[0])
          e.target.value = ''
        }}
      />
      {upload.error && (
        <FormError>
          {upload.error}{' '}
          {upload.retry && (
            <Button type="button" variant="ghost" disabled={locked} onClick={upload.retry}>
              {mediaReferenceMessages.retryUpload}
            </Button>
          )}
        </FormError>
      )}
    </section>
  )
}
