import { colorDragType } from '../../hooks/use-color-track'
import { useEffect, useRef } from 'react'
import { Ellipsis, Pencil, Trash2 } from 'lucide-react'
import { Button } from '../controls/drag-button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

import { createClipFramePainter } from '../../rendering/draw-clip-frame'
import { useI18n } from '../../video-editor-context'
import type { ClipColorAdjustment } from '../../types'

export function GradePresetCard({
  name,
  dragKey,
  color,
  disabled,
  selected,
  onSelect,
  onAdd,
  onRename,
  onRemove,
}: {
  name: string
  dragKey: string

  color: ClipColorAdjustment
  disabled: boolean
  selected?: boolean
  onSelect: () => void
  onAdd?: () => void
  onRename?: () => void
  onRemove?: () => void
}) {
  const { t } = useI18n()

  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const node = canvas.current
    if (!node) return
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => {
      const ctx = node.getContext('2d')
      if (!ctx) return
      const ratio = Math.max(ctx.canvas.width / image.width, ctx.canvas.height / image.height)
      const w = ratio * image.width,
        h = ratio * image.height
      ctx.drawImage(image, (ctx.canvas.width - w) / 2, (ctx.canvas.height - h) * 0.12, w, h)
      const paint = createClipFramePainter()
      paint.gradeFrame(ctx, color)
      paint.dispose()
    }
    const load = () => {
      image.src = '/canvas/cinema/drama.webp'
    }
    // Avoid preparing the entire LUT library when the panel opens.
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver(
            (entries) => {
              if (entries.some((entry) => entry.isIntersecting)) {
                observer?.disconnect()
                load()
              }
            },
            { rootMargin: '100px' },
          )
    if (observer) observer.observe(node)
    else load()
    return () => {
      observer?.disconnect()
      image.onload = null
    }
  }, [color])
  return (
    <div className="group/preset relative min-w-0">
      <Button
        variant="ghost"
        aria-pressed={selected}
        aria-label={name}
        disabled={disabled}
        draggable={!!onAdd && !disabled}
        onDragStart={(e) => {
          e.stopPropagation()
          e.dataTransfer.effectAllowed = 'copy'
          // 内置预设传稳定 ID，个人预设传索引以区分重名。
          e.dataTransfer.setData(colorDragType, dragKey)
        }}
        onClick={onSelect}
        className="flex h-auto w-full min-w-0 flex-col items-stretch gap-2 rounded-xl p-0 text-[0.8125rem] font-normal hover:bg-transparent"
      >
        <span className="grid aspect-video place-items-center overflow-hidden rounded-2xl border border-border bg-field group-hover/preset:border-foreground group-has-[[aria-pressed=true]]/preset:border-foreground">
          <canvas ref={canvas} width={288} height={162} className="size-full" />
        </span>
        <span className="truncate px-1 text-left">{name}</span>
      </Button>
      {onRename && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <Button
              aria-label={t('videoEditor.gradeActions', { name })}
              size="icon"
              variant="ghost"
              disabled={disabled}
              className="absolute top-1 right-1 size-7 bg-surface/80"
            >
              <Ellipsis className="size-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={onRename}>
              <Pencil />
              {t('videoEditor.renameGrade')}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onRemove}>
              <Trash2 />
              {t('videoEditor.removeGrade', { name })}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {onAdd && (
        <Button
          aria-label={t('videoEditor.addNamedGrade', { name })}
          disabled={disabled}
          onClick={onAdd}
          className="absolute top-2 left-2 h-7 rounded-lg px-2 text-[0.8125rem] group-focus-within/preset:pointer-events-auto group-focus-within/preset:opacity-100 group-hover/preset:pointer-events-auto group-hover/preset:opacity-100 [@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:opacity-0"
        >
          {t('videoEditor.addGrade')}
        </Button>
      )}
    </div>
  )
}
