import { useMemo, useRef, useState } from 'react'
import { useFrameCallback } from '../../hooks/use-frame-callback'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useI18n } from '../../video-editor-context'
import { editTextBounds } from '../../rendering/draw-text'
import { DEFAULT_CLIP_TRANSFORM, transformMedia, videoBounds } from '../../utils/preview-geometry'
import type { EditClip } from '../../types'

const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const
type Mode = 'move' | (typeof handles)[number]
function resize(
  clip: EditClip,
  mode: Mode,
  dx: number,
  dy: number,
  width: number,
  height: number,
): EditClip {
  const sx = Number(mode.includes('e')) - Number(mode.includes('w'))
  const sy = Number(mode.includes('s')) - Number(mode.includes('n'))
  if (clip.kind === 'audio') return clip
  if (clip.kind === 'text') {
    const box = editTextBounds(clip, width, height)
    const scale = clip.textScale ?? 100
    if (!sy) {
      const maxWidth = Math.min(100, Math.max(1, (((box.width + sx * dx) / width) * 10000) / scale))
      const next = { ...clip, maxWidth }
      const delta = editTextBounds(next, width, height).width - box.width
      let anchor = 0
      if (clip.align === 'left') anchor = -1
      if (clip.align === 'right') anchor = 1
      return { ...next, x: clip.x + ((sx + anchor) * delta) / (2 * width) }
    }
    return {
      ...clip,
      textScale: Math.max(
        5,
        Math.min(1000, scale * (1 + (sx * dx + sy * dy) / Math.max(1, box.width + box.height))),
      ),
    }
  }
  return transformMedia(clip, mode, dx, dy, width, height, false).next
}

export function PreviewSelection({
  clip,
  width,
  height,
  disabled,
  onEditText,
  onDraft,
  onCommit,
  onStop,
}: {
  clip: EditClip
  width: number
  height: number
  disabled: boolean
  onEditText?: () => void
  onDraft: (clip: EditClip | null) => void
  onCommit: (clip: EditClip) => void
  onStop: () => void
}) {
  const { t } = useI18n()
  const drag = useRef<{
    x: number
    y: number
    clip: EditClip
    mode: Mode
  } | null>(null)
  const bounds = useMemo(() => {
    if (clip.kind === 'audio') return { x: 0, y: 0, width: 0, height: 0 }
    return clip.kind === 'text'
      ? editTextBounds(clip, width, height)
      : videoBounds(clip, width, height)
  }, [clip, width, height])
  const [guides, setGuides] = useState<{ x?: number; y?: number }>()
  const changed = (x: number, y: number) => {
    const active = drag.current
    if (!active) return clip
    const dx = x - active.x,
      dy = y - active.y,
      original = active.clip
    if (original.kind === 'video') {
      const { next, guides } = transformMedia(original, active.mode, dx, dy, width, height, true)
      setGuides(guides)
      return next
    }
    if (original.kind === 'text' && active.mode === 'move')
      return {
        ...original,
        x: original.x + dx / width,
        y: original.y + dy / height,
      }
    return resize(original, active.mode, dx, dy, width, height)
  }
  const draft = useFrameCallback((x: number, y: number) => {
    if (drag.current) onDraft(changed(x, y))
  })
  const cancel = () => {
    if (!drag.current) return
    draft.cancel()
    drag.current = null
    setGuides(undefined)
    onDraft(null)
  }
  if (clip.kind === 'audio') return null
  const events = (mode: Mode) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (disabled || e.button !== 0) return
      draft.cancel()
      e.preventDefault()
      e.currentTarget.focus({ preventScroll: true })
      onStop()
      drag.current = {
        x: e.clientX,
        y: e.clientY,
        clip,
        mode,
      }
      setGuides({})
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (drag.current && e.currentTarget.hasPointerCapture(e.pointerId))
        draft.schedule(e.clientX, e.clientY)
    },
    onLostPointerCapture: cancel,
    onPointerCancel: cancel,
    onBlur: cancel,
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      if (!drag.current || !e.currentTarget.hasPointerCapture(e.pointerId)) return
      draft.cancel()
      const moved = Math.hypot(e.clientX - drag.current.x, e.clientY - drag.current.y) >= 3
      const next = changed(e.clientX, e.clientY)
      cancel()
      e.currentTarget.releasePointerCapture(e.pointerId)
      if (moved) onCommit(next)
    },
  })
  return (
    <div
      data-transform-drag={guides !== undefined || undefined}
      onKeyDownCapture={(e) => {
        if (e.key === 'Escape' && drag.current) {
          e.preventDefault()
          e.stopPropagation()
          cancel()
        }
      }}
      className="pointer-events-none absolute border border-foreground"
      style={{
        left: bounds.x,
        top: bounds.y,
        width: bounds.width,
        height: bounds.height,
      }}
    >
      {guides?.x !== undefined && (
        <span
          aria-hidden
          className="absolute z-[1] w-px bg-primary"
          style={{
            left: Math.min(width - 1, guides.x) - bounds.x - 1,
            top: -bounds.y - 1,
            height,
          }}
        />
      )}
      {guides?.y !== undefined && (
        <span
          aria-hidden
          className="absolute z-[1] h-px bg-primary"
          style={{
            top: Math.min(height - 1, guides.y) - bounds.y - 1,
            left: -bounds.x - 1,
            width,
          }}
        />
      )}
      <Button
        variant="ghost"
        aria-label={t('videoEditor.moveSelection')}
        disabled={disabled}
        className="pointer-events-auto absolute inset-0 h-full w-full cursor-move touch-none rounded-none p-0 transition-none hover:bg-transparent active:bg-transparent"
        {...events('move')}
        onClick={(event) => {
          if (event.detail === 2) onEditText?.()
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && onEditText) {
            e.preventDefault()
            e.stopPropagation()
            onEditText()
            return
          }
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
          e.preventDefault()
          const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
          const dy = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
          if (clip.kind === 'text')
            onCommit({
              ...clip,
              x: clip.x + dx * 0.01,
              y: clip.y + dy * 0.01,
            })
          else {
            const transform = clip.transform ?? DEFAULT_CLIP_TRANSFORM
            onCommit({
              ...clip,
              transform: {
                ...transform,
                x: transform.x + dx * 0.01,
                y: transform.y + dy * 0.01,
              },
            })
          }
        }}
      />
      {handles.map((mode) => {
        if (clip.kind === 'text' && (mode === 'n' || mode === 's')) return null
        const horizontal = Number(mode.includes('e')) - Number(mode.includes('w'))
        const vertical = Number(mode.includes('s')) - Number(mode.includes('n'))
        return (
          <Button
            key={mode}
            variant="ghost"
            aria-label={t('videoEditor.resizeSelection') + ' ' + mode.toUpperCase()}
            disabled={disabled}
            className="pointer-events-auto absolute size-6 -translate-x-1/2 -translate-y-1/2 touch-none p-0 transition-none hover:bg-transparent active:bg-transparent"
            style={{
              left: (horizontal + 1) * 50 + '%',
              top: (vertical + 1) * 50 + '%',
              cursor: mode + '-resize',
            }}
            {...events(mode)}
            onKeyDown={(e) => {
              if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
              e.preventDefault()
              const step = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : -1
              onCommit(resize(clip, mode, horizontal * step, vertical * step, width, height))
            }}
          >
            <span className="size-1.5 rounded-full bg-foreground" />
          </Button>
        )
      })}
    </div>
  )
}
