import { useRef } from 'react'
import { Trash2 } from 'lucide-react'
import { Button } from '../controls/drag-button'
import {
  ContextMenu,
  ContextMenuTrigger,
  ContextMenuContent,
  ContextMenuItem,
} from '@/components/video-editor/components/controls/context-menu'
import { cn } from '@opengencanvas/ui/lib/utils'
import { clipHidden, maxTransitionDuration, MIN_CLIP_DURATION, trackId } from '../../utils/timeline'
import type { TransitionSeam } from '../../utils/transition-seams'
import { moveTransitionDragType, type TransitionEditing } from '../../hooks/use-transition-editing'
import { useI18n } from '../../video-editor-context'
import { TransitionIcon } from '../workspace/edit-workspace'

export function TransitionRange({
  seam,
  editing,
  zoom,
  onReplace,
}: {
  seam: TransitionSeam
  editing: TransitionEditing
  zoom: number
  onReplace: () => void
}) {
  const { t } = useI18n()
  const drag = useRef<{ x: number; duration: number; side: number; pointer: number } | undefined>(
    undefined,
  )
  const tr = seam.right.transition!
  const value = tr.requestedDuration ?? tr.duration
  const max = maxTransitionDuration(seam.left, seam.right)
  const min = Math.min(MIN_CLIP_DURATION, max)
  const selected = editing.selected.some((s) => s.right.id === seam.right.id)
  const focused = editing.active?.right.id === seam.right.id
  const width = Math.max(2, tr.duration * zoom)
  const label = t('videoEditor.transitionMarker', {
    name: t(`videoEditor.transition_${tr.kind}`),
    seconds: Number(tr.duration.toFixed(3)),
  })
  const clamp = (n: number) => Math.min(max, Math.max(min, Math.round(n * 1000) / 1000))
  const cancel = () => {
    if (drag.current) {
      drag.current = undefined
      editing.cancel()
    }
  }
  const remove = () => editing.remove(selected ? undefined : seam)
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild disabled={editing.disabled}>
        <div
          role="toolbar"
          data-transition-range={seam.right.id}
          data-video-editor-controls
          draggable={focused && !editing.disabled}
          onDragStart={(event) => {
            event.stopPropagation()
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData(moveTransitionDragType, seam.right.id)
          }}
          className={cn(
            'pointer-events-none absolute inset-y-0 z-[2] -translate-x-1/2 rounded-[4px] bg-black/40 text-white',
            selected && 'ring-1 ring-inset ring-white',
            focused && 'pointer-events-auto z-[4] bg-black/60',
          )}
          style={{ left: seam.time * zoom, width }}
          onKeyDown={(e) => {
            if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
              e.preventDefault()
              e.stopPropagation()
              const timeline = e.currentTarget.closest('[data-edit-timeline]')
              const candidates = editing.seams.filter(
                (cut) =>
                  trackId(cut.right) === trackId(seam.right) &&
                  !cut.right.transition &&
                  !clipHidden(editing.display, cut.right),
              )
              const target =
                e.key === 'ArrowLeft'
                  ? candidates.reverse().find((cut) => cut.time < seam.time)
                  : candidates.find((cut) => cut.time > seam.time)
              if (target && editing.move(seam.right.id, target.right.id))
                requestAnimationFrame(() =>
                  timeline
                    ?.querySelector<HTMLElement>(
                      `[data-transition-range="${CSS.escape(target.right.id)}"]`,
                    )
                    ?.focus({ preventScroll: true }),
                )
              return
            }
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              cancel()
              editing.clear()
            }
          }}
          tabIndex={focused ? 0 : undefined}
          aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
          aria-label={label}
        >
          {(!focused || width >= 50) && (
            <Button
              variant="ghost"
              draggable={!editing.disabled}
              disabled={editing.disabled}
              aria-pressed={focused ? undefined : selected}
              aria-label={focused ? t('videoEditor.removeTransition') : label}
              title={focused ? t('videoEditor.removeTransition') : label}
              className={cn(
                'pointer-events-auto absolute top-1/2 left-1/2 size-6 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-md p-0 text-white hover:bg-white/30 hover:text-white',
                focused && 'bg-white/25 backdrop-blur-sm',
              )}
              onClick={(e) => {
                const multiple = e.metaKey || e.ctrlKey || e.shiftKey
                if (focused && !multiple) remove()
                else editing.focus(seam, multiple)
              }}
            >
              {focused ? (
                <Trash2 className="size-4" />
              ) : (
                <TransitionIcon className="size-4 drop-shadow-sm" />
              )}
            </Button>
          )}
          {focused &&
            !editing.disabled &&
            ([-1, 1] as const).map((side) => (
              <div
                key={side}
                role="slider"
                tabIndex={0}
                aria-label={t(
                  side < 0 ? 'videoEditor.transitionStart' : 'videoEditor.transitionEnd',
                )}
                aria-valuemin={min}
                aria-valuemax={max}
                aria-valuenow={value}
                aria-valuetext={Number(value.toFixed(3)) + 's'}
                className={cn(
                  'absolute inset-y-0 grid w-3 cursor-ew-resize touch-none place-items-center outline-none after:h-6 after:w-0.5 after:rounded-full after:bg-white focus-visible:after:w-1',
                  side < 0 ? 'left-0' : 'right-0',
                  width < 32 && (side < 0 ? '-translate-x-1/2' : 'translate-x-1/2'),
                )}
                onKeyDown={(e) => {
                  const values: Record<string, number> = {
                    ArrowLeft: value - 0.1,
                    ArrowDown: value - 0.1,
                    ArrowRight: value + 0.1,
                    ArrowUp: value + 0.1,
                    Home: min,
                    End: max,
                  }
                  if (!(e.key in values)) return
                  e.preventDefault()
                  e.stopPropagation()
                  editing.resize(seam, clamp(values[e.key]))
                }}
                onPointerDown={(e) => {
                  if (e.button !== 0 || drag.current) return
                  e.currentTarget.setPointerCapture(e.pointerId)
                  drag.current = {
                    x: e.clientX,
                    duration: value,
                    side,
                    pointer: e.pointerId,
                  }
                }}
                onPointerMove={(e) => {
                  const start = drag.current
                  if (start?.pointer === e.pointerId)
                    editing.resize(
                      seam,
                      clamp(start.duration + (2 * start.side * (e.clientX - start.x)) / zoom),
                      true,
                    )
                }}
                onPointerUp={(e) => {
                  const start = drag.current
                  if (start?.pointer !== e.pointerId) return
                  drag.current = undefined
                  const next = clamp(
                    start.duration + (2 * start.side * (e.clientX - start.x)) / zoom,
                  )
                  if (e.clientX === start.x || next === start.duration) editing.cancel()
                  else editing.resize(seam, next)
                }}
                onPointerCancel={cancel}
                onLostPointerCapture={cancel}
              />
            ))}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="video-editor z-[1610]">
        <ContextMenuItem
          onSelect={() => {
            editing.focus(seam)
            onReplace()
          }}
        >
          {t('videoEditor.replaceTransition')}
        </ContextMenuItem>
        <ContextMenuItem
          disabled={editing.seams.length < 2}
          onSelect={() => editing.applyAll(seam)}
        >
          {t('videoEditor.applyAllTransitions')}
        </ContextMenuItem>
        <ContextMenuItem onSelect={remove}>{t('videoEditor.removeTransition')}</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}
