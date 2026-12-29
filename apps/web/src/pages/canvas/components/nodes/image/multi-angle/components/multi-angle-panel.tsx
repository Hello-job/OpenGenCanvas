import { useCallback, useRef, type FC, type PointerEvent } from 'react'
import { Switch } from '@opengencanvas/ui/components/ui/beui/switch'
import { RotateCcw, X } from 'lucide-react'
import { cn } from '@opengencanvas/ui/lib/utils'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  mapImageAngleDragToValues,
  mapImageAngleValuesToPreview,
} from '@/pages/canvas/editor/image/multi-angle/utils/request-mapping'

interface MultiAnglePanelProps {
  open: boolean
  sourceImageUrl: string
  rotate: number
  tilt: number
  zoom: number
  wideAngle: boolean
  submitting: boolean
  onChange: (patch: { rotate?: number; tilt?: number; zoom?: number; wideAngle?: boolean }) => void
  onClose: () => void
  onReset: () => void
  className?: string
}

type AngleDragStart = {
  pointerId: number
  clientX: number
  clientY: number
  rotate: number
  tilt: number
}

const DRAG_THRESHOLD_PX = 3

const SLIDER_CLASS = [
  'nodrag h-8 min-w-0 flex-1 cursor-pointer appearance-none rounded-full bg-size-[100%_4px] bg-center bg-no-repeat outline-none focus-visible:ring-1 focus-visible:ring-contrast/50',
  '[&::-moz-range-thumb]:size-3.5 [&::-moz-range-thumb]:cursor-pointer [&::-moz-range-thumb]:rounded-full',
  '[&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:shadow-[0_1px_4px_rgba(0,0,0,0.45)]',
  '[&::-webkit-slider-thumb]:size-3.5 [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:appearance-none',
  '[&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-0 [&::-webkit-slider-thumb]:bg-white',
  '[&::-webkit-slider-thumb]:shadow-[0_1px_4px_rgba(0,0,0,0.45)]',
].join(' ')

const rangeBackground = (value: number, min: number, max: number) => {
  const percentage = ((value - min) / (max - min)) * 100
  return `linear-gradient(to right, rgba(255,255,255,0.72) 0 ${percentage}%, rgba(255,255,255,0.12) ${percentage}% 100%)`
}

export const MultiAnglePanel: FC<MultiAnglePanelProps> = ({
  open,
  sourceImageUrl,
  rotate,
  tilt,
  zoom,
  wideAngle,
  submitting,
  onChange,
  onClose,
  onReset,
  className,
}) => {
  const boxRef = useRef<HTMLDivElement | null>(null)
  const dragStartRef = useRef<AngleDragStart | null>(null)

  const updateFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const dragStart = dragStartRef.current
      const rect = boxRef.current?.getBoundingClientRect()
      if (!dragStart || !rect) return

      const deltaX = clientX - dragStart.clientX
      const deltaY = clientY - dragStart.clientY
      if (Math.hypot(deltaX, deltaY) < DRAG_THRESHOLD_PX) return

      onChange(
        mapImageAngleDragToValues({
          rotate: dragStart.rotate,
          tilt: dragStart.tilt,
          deltaX,
          deltaY,
          width: rect.width,
          height: rect.height,
        }),
      )
    },
    [onChange],
  )

  const handlePointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (submitting) return
      event.preventDefault()
      event.stopPropagation()
      dragStartRef.current = {
        pointerId: event.pointerId,
        clientX: event.clientX,
        clientY: event.clientY,
        rotate,
        tilt,
      }
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    [rotate, tilt, submitting],
  )

  const handlePointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (dragStartRef.current?.pointerId !== event.pointerId) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      updateFromPointer(event.clientX, event.clientY)
    },
    [updateFromPointer],
  )

  const finishPointerDrag = useCallback((event: PointerEvent<HTMLDivElement>) => {
    if (dragStartRef.current?.pointerId !== event.pointerId) return
    dragStartRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }, [])

  if (!open) return null

  const previewTransform = mapImageAngleValuesToPreview({
    rotate,
    tilt,
    zoom,
    wideAngle,
  })
  return (
    <div
      className={cn(
        'nodrag min-h-[280px] w-[480px] max-w-[calc(100vw-24px)] overflow-hidden bg-panel text-contrast',
        className,
      )}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <div className="grid min-h-[280px] w-full grid-cols-[minmax(0,1fr)_240px] max-[504px]:grid-cols-1">
        <div className="relative min-h-[240px] overflow-hidden bg-field">
          <div
            ref={boxRef}
            className="relative flex size-full touch-none items-center justify-center overflow-hidden select-none"
            style={{
              perspective: '1000px',
            }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishPointerDrag}
            onPointerCancel={finishPointerDrag}
          >
            <div
              className="relative size-[72px] cursor-grab transition-transform duration-180 ease-out active:cursor-grabbing motion-reduce:transition-none"
              style={{
                transformStyle: 'preserve-3d',
                transform: `rotateX(${previewTransform.rotateXDegrees}deg) rotateY(${previewTransform.rotateYDegrees}deg) scale3d(${previewTransform.scale}, ${previewTransform.scale}, ${previewTransform.scale})`,
              }}
            >
              <div
                className="absolute flex h-full w-full items-center justify-center overflow-hidden rounded-sm border border-contrast/20 bg-field select-none"
                style={{
                  transform: 'rotateY(0deg) translateZ(36px)',
                  backfaceVisibility: 'hidden',
                }}
              >
                <img
                  src={sourceImageUrl}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="pointer-events-none h-full w-full object-cover"
                />
              </div>
              <div
                className="absolute flex h-full w-full items-center justify-center rounded-sm border border-border bg-surface-dim select-none"
                style={{
                  transform: 'rotateY(180deg) translateZ(36px)',
                  backfaceVisibility: 'hidden',
                }}
              >
                <span className="text-sm font-medium text-soft">BK</span>
              </div>
              <div
                className="absolute flex h-full w-full items-center justify-center rounded-sm border border-border bg-surface-dim select-none"
                style={{
                  transform: 'rotateY(-90deg) translateZ(36px)',
                  backfaceVisibility: 'hidden',
                }}
              >
                <span className="text-sm font-medium text-soft">L</span>
              </div>
              <div
                className="absolute flex h-full w-full items-center justify-center rounded-sm border border-border bg-surface-dim select-none"
                style={{
                  transform: 'rotateY(90deg) translateZ(36px)',
                  backfaceVisibility: 'hidden',
                }}
              >
                <span className="text-sm font-medium text-soft">R</span>
              </div>
              <div
                className="absolute flex h-full w-full items-center justify-center rounded-sm border border-border bg-surface-dim select-none"
                style={{
                  transform: 'rotateX(90deg) translateZ(36px)',
                  backfaceVisibility: 'hidden',
                }}
              >
                <span className="text-sm font-medium text-soft">T</span>
              </div>
              <div
                className="absolute flex h-full w-full items-center justify-center rounded-sm border border-border bg-surface-dim select-none"
                style={{
                  transform: 'rotateX(-90deg) translateZ(36px)',
                  backfaceVisibility: 'hidden',
                }}
              >
                <span className="text-sm font-medium text-soft">B</span>
              </div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              className="absolute right-3 bottom-3 inline-flex items-center gap-1 rounded-[var(--radius-control)] px-1.5 py-1 text-sm text-soft transition-colors hover:bg-contrast/5 hover:text-soft"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation()
                onReset()
              }}
            >
              <RotateCcw className="size-3.5" />
              重置
            </Button>
          </div>
        </div>

        <aside className="flex min-h-0 flex-col border-l border-contrast/[0.06] bg-panel px-3 pt-2.5 pb-2.5">
          <div className="flex h-6 items-center justify-between">
            <h2 className="m-0 text-sm leading-none font-medium text-contrast/90">视角</h2>
            <Button
              variant="ghost"
              size="sm"
              type="button"
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent p-0 text-soft transition-colors hover:bg-contrast/5 hover:text-contrast/70"
              onClick={(event) => {
                event.stopPropagation()
                onClose()
              }}
              aria-label="关闭多角度设置"
            >
              <X className="size-3.5" />
            </Button>
          </div>

          <div className="mt-2 flex min-h-0 flex-1 flex-col gap-1.5">
            <section className="space-y-1.5">
              <span className="block text-sm leading-none font-semibold text-soft">水平旋转</span>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={-90}
                  max={90}
                  value={rotate}
                  aria-label="水平旋转角度"
                  onChange={(e) => onChange({ rotate: Number(e.target.value) })}
                  className={SLIDER_CLASS}
                  style={{ backgroundImage: rangeBackground(rotate, -90, 90) }}
                  onPointerDown={(event) => event.stopPropagation()}
                />
                <output className="flex h-7 min-w-[52px] items-center justify-center rounded-lg bg-contrast/[0.055] px-2 text-sm font-semibold text-contrast/90 tabular-nums">
                  {rotate}°
                </output>
              </div>
            </section>

            <section className="space-y-1.5">
              <span className="block text-sm leading-none font-semibold text-soft">垂直倾斜</span>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={-45}
                  max={45}
                  value={tilt}
                  aria-label="俯仰角度"
                  onChange={(e) => onChange({ tilt: Number(e.target.value) })}
                  className={SLIDER_CLASS}
                  style={{ backgroundImage: rangeBackground(tilt, -45, 45) }}
                  onPointerDown={(event) => event.stopPropagation()}
                />
                <output className="flex h-7 min-w-[52px] items-center justify-center rounded-lg bg-contrast/[0.055] px-2 text-sm font-semibold text-contrast/90 tabular-nums">
                  {tilt}°
                </output>
              </div>
            </section>

            <section className="space-y-1.5">
              <span className="block text-sm leading-none font-semibold text-soft">镜头推进</span>
              <div className="flex items-center gap-2">
                <input
                  type="range"
                  min={0}
                  max={10}
                  value={zoom}
                  aria-label="镜头推进"
                  onChange={(e) => onChange({ zoom: Number(e.target.value) })}
                  className={SLIDER_CLASS}
                  style={{ backgroundImage: rangeBackground(zoom, 0, 10) }}
                  onPointerDown={(event) => event.stopPropagation()}
                />
                <output className="flex h-7 min-w-[52px] items-center justify-center rounded-lg bg-contrast/[0.055] px-2 text-sm font-semibold text-contrast/90 tabular-nums">
                  {zoom}
                </output>
              </div>
            </section>

            <section className="mt-0.5 flex items-center justify-between border-t border-contrast/[0.07] pt-2.5">
              <span className="text-sm font-semibold text-contrast/80">广角镜头</span>
              <Switch
                checked={wideAngle}
                onCheckedChange={(checked) => onChange({ wideAngle: checked })}
                ariaLabel="广角镜头"
              />
            </section>
          </div>
        </aside>
      </div>
    </div>
  )
}
