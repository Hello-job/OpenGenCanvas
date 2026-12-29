import { X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import type { VideoEditorSource } from '@/components/video-editor/types'
import { translate as t } from '../../services'

export function SourcePreview({ source, close }: { source: VideoEditorSource; close: () => void }) {
  return (
    <div
      role="group"
      aria-label={t('videoEditor.sourcePreview', { name: source.label })}
      className="absolute inset-0 z-10 grid place-items-center overflow-hidden bg-background p-3"
    >
      {source.kind === 'image' && (
        <img src={source.url} alt={source.label} className="size-full min-h-0 object-contain" />
      )}
      {source.kind === 'video' && (
        // oxlint-disable-next-line jsx-a11y/media-has-caption -- Source media has no separate caption track before editing.
        <video
          src={source.url}
          aria-label={source.label}
          className="size-full min-h-0 object-contain"
          playsInline
          controls
          preload="metadata"
        />
      )}
      {source.kind === 'audio' && (
        // oxlint-disable-next-line jsx-a11y/media-has-caption -- Source media has no separate caption track before editing.
        <audio
          src={source.url}
          aria-label={source.label}
          className="w-full max-w-sm"
          controls
          preload="metadata"
        />
      )}
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('videoEditor.closeSourcePreview')}
        className="absolute top-2 right-2 bg-field"
        onClick={close}
      >
        <X className="size-4" />
      </Button>
    </div>
  )
}
