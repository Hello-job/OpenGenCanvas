import { CanvasPreviewImage } from '@/pages/canvas/components/canvas-preview-image'
import { canvasMessages } from '@/i18n/messages/canvas'
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import { ArrowRightLeft, Video } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { ReferenceTile } from '@/components/prompt/reference-tile'
import type { PromptReference } from '@/pages/canvas/editor/prompt'
import { cn } from '@opengencanvas/ui/lib/utils'
import { useState } from 'react'

export function ReferenceThumbnail({
  reference,
  className,
}: {
  reference: PromptReference
  className?: string
}) {
  const result = reference.node.data.result
  const [previewDuration, setPreviewDuration] = useState<{ id: string; milliseconds: number }>()
  const duration =
    result?.contentType === 'video/mp4'
      ? (result.durationMs ??
        (previewDuration?.id === result.id ? previewDuration.milliseconds : undefined))
      : undefined
  return result && reference.node.type === 'image' ? (
    <CanvasPreviewImage
      asset={result}
      alt=""
      draggable={false}
      className={cn('size-8 rounded-[var(--radius-control)] object-cover', className)}
    />
  ) : (
    <span
      className={cn(
        'relative grid size-8 place-items-center overflow-hidden rounded-[var(--radius-control)] bg-contrast/5',
        className,
      )}
    >
      <Video className="size-3.5" />
      {result?.contentType === 'video/mp4' && (
        <>
          <video
            src={result.url}
            preload="metadata"
            muted
            playsInline
            aria-hidden
            className="pointer-events-none absolute inset-0 size-full object-cover"
            onLoadedMetadata={({ currentTarget }) => {
              if (Number.isFinite(currentTarget.duration) && currentTarget.duration > 0)
                setPreviewDuration({ id: result.id, milliseconds: currentTarget.duration * 1000 })
            }}
          />
          {!!duration && (
            <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/60 text-center text-xs leading-4 text-white tabular-nums">
              {Math.round(duration / 100) / 10}s
            </span>
          )}
        </>
      )}
    </span>
  )
}

export function PromptReferences({
  references,
  disabled,
  reorder,
  frames = false,
  ...actions
}: {
  references: PromptReference[]
  disabled: boolean
  reorder: (ids: string[]) => void
  insert: (id: string) => void
  remove: (id: string) => void
  focus: (id: string) => void
  frames?: boolean
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const move = (from: number, to: number) => {
    if (from < 0 || to < 0 || from === to || to >= references.length) return
    reorder(arrayMove(references, from, to).map((reference) => reference.node.id))
  }
  if (!references.length) return null
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={({ active, over }) => {
        if (over)
          move(
            references.findIndex((ref) => ref.node.id === active.id),
            references.findIndex((ref) => ref.node.id === over.id),
          )
      }}
      accessibility={{
        screenReaderInstructions: {
          draggable: '按空格开始排序，方向键移动，再按空格确认，Escape 取消。',
        },
        announcements: {
          onDragStart: () => '开始排序引用',
          onDragOver: ({ over }) =>
            over
              ? `移动到第 ${references.findIndex((ref) => ref.node.id === over.id) + 1} 位`
              : undefined,
          onDragEnd: () => '引用排序已更新',
          onDragCancel: () => '已取消排序',
        },
      }}
    >
      <SortableContext
        items={references.map((reference) => reference.node.id)}
        strategy={rectSortingStrategy}
      >
        <div
          className="nodrag nopan flex min-w-0 flex-wrap items-center gap-2"
          role="group"
          aria-label="引用资源"
        >
          {references.map((reference, index) => (
            <ReferenceTile
              key={reference.node.id}
              id={reference.node.id}
              label={reference.label}
              thumbnailClassName="size-12"
              preview={
                reference.node.type === 'image' ? (
                  <CanvasPreviewImage
                    asset={reference.node.data.result}
                    alt={reference.node.name}
                    className="max-h-40 w-48 rounded-lg object-contain"
                  />
                ) : (
                  <span className="flex max-w-56 flex-col gap-1.5">
                    <video
                      className="max-h-48 w-full rounded-lg object-contain"
                      src={reference.node.data.result?.url}
                      muted
                      playsInline
                      preload="metadata"
                    />
                    <span className="truncate px-1 text-xs">{reference.node.name}</span>
                  </span>
                )
              }
              disabled={disabled}
              index={index}
              count={references.length}
              move={move}
              {...actions}
            >
              <ReferenceThumbnail reference={reference} className="size-full rounded-none" />
              {frames && references.length === 2 && reference.node.type === 'image' && (
                <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/65 py-0.5 text-center text-[10px] leading-3 text-white group-hover/reference:opacity-0">
                  {index === 0
                    ? canvasMessages.videoPrompt.firstFrame
                    : canvasMessages.videoPrompt.lastFrame}
                </span>
              )}
            </ReferenceTile>
          ))}
          {frames &&
            references.length === 2 &&
            references.every((ref) => ref.node.type === 'image') && (
              <IconButton
                aria-label={canvasMessages.videoPrompt.swapFrames}
                disabled={disabled}
                className="size-7 text-soft"
                onClick={() => move(0, 1)}
              >
                <ArrowRightLeft />
              </IconButton>
            )}
        </div>
      </SortableContext>
    </DndContext>
  )
}
