import { Button as MediaButton } from '@/components/video-editor/components/controls/drag-button'
import { useState } from 'react'
import { AudioLines, Check, ChevronDown, Film, Grid2X2, Image, Plus } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useI18n } from '@/components/video-editor/video-editor-context'

import { cn } from '@opengencanvas/ui/lib/utils'
import { VIDEO_EDITOR_MEDIA_DRAG_TYPE, type CanvasMediaItem } from './video-editor-canvas-media'

export type MediaGridActions = {
  listView?: boolean
  disabled: boolean
  added: ReadonlySet<string>
  previewedSource?: string
  onPreviewSource: (source: CanvasMediaItem) => void
  onDragSource?: (source: CanvasMediaItem | null) => void
  onAdd: (source: CanvasMediaItem) => void
}

export function VideoEditorMediaGrid({
  items,
  group,
  ...actions
}: MediaGridActions & { items: CanvasMediaItem[]; group?: string }) {
  const [expanded, setExpanded] = useState(true)
  return (
    <div className="min-w-0">
      {group && (
        <Button
          variant="ghost"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="mb-1 h-8 w-full justify-start px-1 text-foreground"
        >
          <Grid2X2 aria-hidden="true" className="size-4" />
          <span className="truncate">{group}</span>
          <ChevronDown
            aria-hidden="true"
            className={cn('ms-auto size-4', !expanded && '-rotate-90')}
          />
        </Button>
      )}
      {(!group || expanded) && (
        <ul
          className={cn(
            'grid gap-3',
            !actions.listView && 'grid-cols-[repeat(auto-fill,minmax(96px,1fr))]',
          )}
        >
          {items.map((source) => (
            <MediaTile key={source.identity} source={source} {...actions} />
          ))}
        </ul>
      )}
    </div>
  )
}

function MediaTile({
  source,
  listView,
  added,
  disabled,
  previewedSource,
  onPreviewSource,
  onDragSource,
  onAdd,
}: MediaGridActions & { source: CanvasMediaItem }) {
  const { t } = useI18n()
  const [failedUrl, setFailedUrl] = useState<string>()
  let thumbnail = source.thumbUrl
  if (source.kind === 'image') thumbnail ??= source.url

  const Icon = { image: Image, video: Film, audio: AudioLines }[source.kind]
  const preview = t('videoEditor.previewSource', { name: source.label })
  const action = t('videoEditor.addSource', { name: source.label })
  const included = added.has(source.url)
  return (
    <li className="group relative min-w-0">
      <MediaButton
        draggable={!disabled}
        onDragStart={(event) => {
          if (disabled) {
            event.preventDefault()
            return
          }
          event.dataTransfer.effectAllowed = 'copy'
          event.dataTransfer.setData(VIDEO_EDITOR_MEDIA_DRAG_TYPE, source.identity)
          onDragSource?.(source)
        }}
        onDragEnd={() => onDragSource?.(null)}

        variant="ghost"
        aria-label={preview}
        aria-description={included ? t('videoEditor.mediaAdded') : undefined}
        title={preview}
        aria-pressed={previewedSource === source.identity}
        onClick={() => onPreviewSource(source)}
        className={cn(
          'group/preview flex h-auto w-full min-w-0 gap-2 p-0 text-start text-[0.8125rem] font-normal text-foreground hover:bg-transparent',
          listView ? 'flex-row justify-start pe-10' : 'flex-col items-stretch',
        )}
      >
        <span
          className={cn(
            listView ? 'size-12 shrink-0' : 'w-full',
            'relative grid aspect-square place-items-center overflow-hidden rounded-2xl bg-field text-muted-foreground outline-offset-[-2px] group-hover/preview:outline group-hover/preview:outline-muted-foreground group-aria-pressed/preview:outline-2 group-aria-pressed/preview:outline-primary',
          )}
        >
          <Icon aria-hidden="true" className="size-5" />
          {source.kind === 'video' && !thumbnail && (
            <video
              muted
              playsInline
              preload="metadata"
              draggable={false}
              className="pointer-events-none absolute inset-0 size-full object-cover"
              src={source.url + '#t=0.01'}
            />
          )}
          {thumbnail && thumbnail !== failedUrl && (
            <img
              src={thumbnail}
              loading="lazy"
              draggable={false}
              alt=""
              className="absolute inset-0 size-full object-cover"
              onError={() => setFailedUrl(thumbnail)}
            />
          )}
          {included && (
            <span
              aria-hidden="true"
              className="absolute end-2 top-2 grid size-6 place-items-center rounded-lg bg-black/70 text-white"
            >
              <Check aria-hidden="true" className="size-3.5" />
            </span>
          )}
        </span>
        <span className="truncate px-1 leading-5">{source.label}</span>
      </MediaButton>
      <Button
        variant="ghost"
        size="icon"
        aria-label={action}
        title={action}
        disabled={disabled}
        draggable={!disabled}
        onClick={() => onAdd(source)}
        className={cn(
          listView ? 'top-2' : 'bottom-9',
          'absolute end-1 size-7 rounded-full bg-surface-raised text-foreground hover:bg-foreground hover:text-background [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-focus-within:opacity-100 [@media(hover:hover)]:group-hover:opacity-100',
        )}
      >
        <Plus aria-hidden="true" className="size-4" />
        <span className="sr-only">{source.label}</span>
      </Button>
    </li>
  )
}
