import { useRef, useState, type PointerEvent } from 'react'
import { Tooltip as TooltipLabel } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { capturePointer, releasePointer } from '@opengencanvas/ui/lib/beui/touch'
import { snapSliderValue } from '@/components/video-editor/hooks/use-slider'
import { cn } from '@opengencanvas/ui/lib/utils'
import { dbToGain, gainToDb } from '../../utils/audio-envelope'
import { clipDuration } from '../../utils/clip-timing'
import type { MediaClip } from '../../types'
import { useI18n } from '../../video-editor-context'

type Field = 'gain' | 'fadeIn' | 'fadeOut'
// 对数推子保留底部 2% 静音区。此曲率让 -60 至 +20 dB 中的 0 dB 落在高度 30%。
const curve = 138.791029828267
const heightAt = (db: number) =>
  0.02 + (0.98 * Math.expm1((Math.log1p(curve) * (db + 60)) / 80)) / curve
const dbAt = (height: number) =>
  -60 + (80 * Math.log1p((curve * Math.max(0, height - 0.02)) / 0.98)) / Math.log1p(curve)

export function TimelineAudioControls({
  clip,
  width,
  moveClip,
  onDraft,
  onCommit,
}: {
  clip: MediaClip
  width: number
  moveClip: {
    select: (toggle: boolean) => void
    start: (x: number, y: number, target: HTMLElement) => void
    preview: (x: number, y: number) => void
    finish: (event: PointerEvent<HTMLDivElement>) => void
    cancel: () => void
  }
  onDraft: (clip: MediaClip | null) => void
  onCommit: (clip: MediaClip) => void
}) {
  const { t } = useI18n()
  const drag = useRef<
    | {
        pointer: number
        x: number
        y: number
        initial: number
        span: number
        intent?: 'clip' | 'audio'
      }
    | undefined
  >(undefined)
  const [label, setLabel] = useState<{ field: Field; x: number }>()
  const duration = clipDuration(clip)
  const cancel = () => {
    if (drag.current?.intent === 'clip') moveClip.cancel()
    drag.current = undefined
    setLabel(undefined)
    onDraft(null)
  }
  const gainPosition = heightAt(gainToDb(clip.volume)) * 100 + '%'
  return (
    <div
      className={cn(
        'group/audio pointer-events-none absolute inset-x-0 bottom-0',
        clip.kind === 'audio' ? 'h-full' : 'h-4 max-h-[35%]',
      )}
    >
      <div aria-hidden="true" className="edit-audio-graphics absolute inset-0 overflow-hidden">
        {(clip.fadeIn > 0 || clip.fadeOut > 0) && (
          <svg
            className="absolute inset-0 size-full fill-black/35"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
          >
            {(['fadeIn', 'fadeOut'] as const).map((field) => {
              const w = 100 * Math.min(1, clip[field] / duration)
              return (
                <path
                  key={field}
                  transform={field === 'fadeOut' ? 'translate(100) scale(-1 1)' : undefined}
                  d={`M0 0 H${w} C${0.65 * w} 0 ${0.35 * w} 100 0 100 Z`}
                />
              )
            })}
          </svg>
        )}
        <span
          className="absolute inset-x-0 h-px translate-y-1/2 bg-foreground/80 opacity-[var(--edit-gain-opacity,0)] group-hover/clip:opacity-100 group-has-[:focus-visible]/audio:opacity-100 group-has-[[aria-orientation=vertical]:hover]/audio:h-0.5 group-has-[[data-slider-value]]/audio:opacity-100"
          style={{ bottom: gainPosition }}
        />
      </div>
      {(['gain', 'fadeIn', 'fadeOut'] as const).map((field) => {
        const gain = field === 'gain',
          reverse = field === 'fadeOut'
        // 扣除边框和两端裁剪手柄后，每个指针目标至少留 24px。窄片段仍可用键盘调节。
        const interactive = width >= (gain ? 50 : 106)
        const name = t('videoEditor.' + field)
        const min = gain ? -60 : 0
        const max = gain ? 20 : Math.max(0, duration - (reverse ? clip.fadeIn : clip.fadeOut))
        const value = gain ? gainToDb(clip.volume) : Math.min(clip[field], max)
        const text = gain ? value.toFixed(1) + ' dB' : value.toFixed(2) + 's'
        const change = (n: number) =>
          gain ? { ...clip, volume: dbToGain(n) } : { ...clip, [field]: n, fadeRange: undefined }
        const position = 100 * (reverse ? 1 - value / duration : value / duration)
        const pointer = (e: PointerEvent<HTMLDivElement>, commit: boolean) => {
          const active = drag.current
          if (active?.pointer !== e.pointerId) return
          const dx = e.clientX - active.x
          const dy = e.clientY - active.y
          // 增益线横跨波形。按起手方向区分移动片段和调整音量。
          if (gain && !active.intent) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) < 4) {
              if (commit) {
                cancel()
                releasePointer(e.currentTarget, e.pointerId)
                moveClip.select(e.ctrlKey || e.metaKey || e.shiftKey)
              }
              return
            }
            active.intent = Math.abs(dx) > Math.abs(dy) ? 'clip' : 'audio'
            if (active.intent === 'clip') {
              moveClip.start(active.x, active.y, e.currentTarget)
              setLabel(undefined)
            }
          }
          if (active.intent === 'clip') {
            if (commit) {
              drag.current = undefined
              moveClip.finish(e)
            } else moveClip.preview(e.clientX, e.clientY)
            return
          }
          const delta = (gain ? dy : dx) / active.span
          let next = active.initial + (reverse ? -delta : delta) * duration
          if (gain) {
            const h = heightAt(active.initial) - delta
            next = Math.abs(h - 0.3) * active.span <= 0.5 ? 0 : dbAt(h)
          }
          next = delta === 0 ? active.initial : snapSliderValue(next, min, max, gain ? 0.1 : 0.01)
          if (commit) {
            cancel()
            releasePointer(e.currentTarget, e.pointerId)
            if (Math.abs(next - active.initial) > 1e-7) onCommit(change(next))
          } else {
            setLabel({
              field,
              x: e.clientX - e.currentTarget.getBoundingClientRect().left,
            })
            onDraft(change(next))
          }
        }
        const slider = (
          <div
            key={field}
            role="slider"
            tabIndex={0}
            aria-label={name}
            aria-valuemin={min}
            aria-valuemax={max}
            aria-valuenow={value}
            aria-valuetext={text}
            aria-orientation={gain ? 'vertical' : 'horizontal'}
            data-slider-value={label?.field === field ? text : undefined}
            className={cn(
              'absolute z-[2] grid touch-none place-items-center opacity-0 outline-none focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-primary',
              interactive &&
                'group-hover/clip:pointer-events-auto group-hover/clip:opacity-100 pointer-coarse:group-[.edit-clip-selected]/clip:pointer-events-auto pointer-coarse:group-[.edit-clip-selected]/clip:opacity-100',
              !gain && clip.kind === 'audio' && 'top-0 after:size-1.5',
              !gain && clip.kind === 'video' && 'bottom-0 after:size-2 after:translate-y-1',
              // 增益线经过裁剪手柄时，两端仍优先响应裁剪。
              gain
                ? 'inset-x-[min(1rem,25%)] h-6 cursor-ns-resize'
                : 'size-6 -translate-x-1/2 cursor-ew-resize after:rounded-full after:bg-foreground after:shadow-sm hover:after:size-2.5',
              label?.field === field && 'pointer-events-auto opacity-100 focus-visible:ring-0',
            )}
            style={
              gain
                ? {
                    bottom: `clamp(0px,calc(${gainPosition} - 12px),calc(100% - 24px))`,
                  }
                : { left: `clamp(28px,${position}%,calc(100% - 28px))` }
            }
            onPointerDown={(e) => {
              if (e.button !== 0 || drag.current) return
              e.preventDefault()
              const rect = e.currentTarget.parentElement!.getBoundingClientRect()
              const span = gain ? rect.height : rect.width
              if (!span) return
              e.currentTarget.focus({ preventScroll: true })
              capturePointer(e.currentTarget, e.pointerId)
              drag.current = {
                pointer: e.pointerId,
                x: e.clientX,
                y: e.clientY,
                initial: value,
                span,
              }
              setLabel({
                field,
                x: e.clientX - e.currentTarget.getBoundingClientRect().left,
              })
            }}
            onPointerMove={(e) => pointer(e, false)}
            onPointerUp={(e) => pointer(e, true)}
            onLostPointerCapture={() => {
              if (drag.current) cancel()
            }}
            onPointerCancel={cancel}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && drag.current) {
                e.preventDefault()
                e.stopPropagation()
                cancel()
                return
              }
              const step = (gain ? 1 : 0.1) * (reverse ? -1 : 1)
              const values: Record<string, number> = {
                ArrowLeft: value - step,
                ArrowDown: value - step,
                ArrowRight: value + step,
                ArrowUp: value + step,
                Home: min,
                End: max,
              }
              if (!(e.key in values) || drag.current) return
              e.preventDefault()
              e.stopPropagation()
              const next = snapSliderValue(values[e.key], min, max, 0.01)
              if (next !== value) onCommit(change(next))
            }}
          >
            {label?.field === field && (
              <span
                className="pointer-events-none absolute bottom-full z-[3] mb-1 -translate-x-1/2 rounded-sm bg-background px-1 text-xs whitespace-nowrap text-foreground tabular-nums"
                style={{ left: gain ? label.x : '50%' }}
              >
                {text}
              </span>
            )}
          </div>
        )
        if (gain) return slider
        return (
          <TooltipLabel key={field} content={name} disabled={label !== undefined}>
            {slider}
          </TooltipLabel>
        )
      })}
    </div>
  )
}
