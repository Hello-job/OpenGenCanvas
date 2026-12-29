import { useRef, useState, type PointerEvent } from 'react'
import { cn } from '@opengencanvas/ui/lib/utils'
import {
  drawnRegion,
  type Point,
  type EditRegion,
  type RegionTool,
} from '@/lib/image-tool/edit-regions'

export function ImageRegionSurface({
  src,
  regions,
  selected,
  disabled,
  tool,
  zoom,
  onAdd,
  onMove,
  onRemove,
}: {
  src: string
  regions: EditRegion[]
  selected: number
  disabled: boolean
  tool: RegionTool
  zoom: number
  onAdd: (box: EditRegion) => void
  onMove: (box: EditRegion) => void
  onRemove: (index: number) => void
}) {
  const path = useRef<Point[]>([])
  const [preview, setPreview] = useState<EditRegion>()
  function point(e: PointerEvent<HTMLButtonElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    const pct = (v: number) => Math.min(100, Math.max(0, Math.round(v * 100)))
    return { x: pct((e.clientX - r.left) / r.width), y: pct((e.clientY - r.top) / r.height) }
  }
  function cancel() {
    path.current = []
    setPreview(undefined)
  }
  function extend(p: Point) {
    const last = path.current.at(-1)
    if (!last || last.x !== p.x || last.y !== p.y) path.current.push(p)
  }
  function draw(e: PointerEvent<HTMLButtonElement>, finish: boolean) {
    if (!path.current.length || !e.isPrimary || tool === 'eraser') return
    extend(point(e))
    const r = drawnRegion(tool, path.current)
    if (finish) {
      cancel()
      onAdd(r)
    } else setPreview(r)
  }
  function keyboard() {
    if (tool === 'eraser') {
      if (regions[selected]) onRemove(selected)
      return
    }
    onAdd(
      drawnRegion(tool, [
        { x: 42, y: 42 },
        { x: 58, y: 58 },
      ]),
    )
  }
  const marks = preview ? [...regions, preview] : regions
  return (
    <div className="max-h-[55dvh] w-full overflow-auto text-center">
      <div className="relative inline-block align-middle" style={{ zoom: zoom / 100 }}>
        <img
          src={src}
          alt="待编辑原图"
          draggable={false}
          className="block max-h-[48dvh] max-w-[min(90vw,52rem)] object-contain"
        />
        <button
          aria-label="标记图片区域"
          disabled={disabled}
          type="button"
          className="absolute inset-0 cursor-crosshair touch-none overflow-hidden"
          onClick={(e) => {
            if (!e.detail) keyboard()
          }}
          onKeyDown={(e) => {
            const r = regions[selected]
            if (!r || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return
            e.preventDefault()
            const d = e.shiftKey ? 5 : 1,
              x = Math.max(
                0,
                Math.min(
                  100 - r.width,
                  r.x + (e.key === 'ArrowRight' ? d : e.key === 'ArrowLeft' ? -d : 0),
                ),
              ),
              y = Math.max(
                0,
                Math.min(
                  100 - r.height,
                  r.y + (e.key === 'ArrowDown' ? d : e.key === 'ArrowUp' ? -d : 0),
                ),
              )
            onMove({
              ...r,
              x,
              y,
              points: r.points?.map((p) => ({ x: p.x + x - r.x, y: p.y + y - r.y })),
            })
          }}
          onPointerDown={(e) => {
            if (disabled || e.button !== 0 || !e.isPrimary) return
            const p = point(e)
            if (tool === 'eraser') {
              const fromEnd = [...regions]
                .reverse()
                .findIndex(
                  (r) => p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height,
                )
              if (fromEnd >= 0) onRemove(regions.length - 1 - fromEnd)
              return
            }
            path.current = [p]
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onPointerMove={(e) => draw(e, false)}
          onPointerUp={(e) => draw(e, true)}
          onPointerCancel={cancel}
          onLostPointerCapture={cancel}
        >
          <svg
            aria-hidden
            className="pointer-events-none absolute inset-0 size-full"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
          >
            <defs>
              <marker
                id="smart-arrow"
                markerWidth="5"
                markerHeight="5"
                refX="4"
                refY="2.5"
                orient="auto"
                viewBox="0 0 5 5"
              >
                <path d="M0 0L5 2.5L0 5Z" className="fill-media-guide" />
              </marker>
            </defs>
            {marks.map(
              (r, i) =>
                r.points && (
                  <polyline
                    key={i}
                    points={r.points.map((p) => p.x + ',' + p.y).join(' ')}
                    fill="none"
                    className="stroke-media-guide"
                    strokeWidth=".8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    markerEnd={r.kind === 'arrow' ? 'url(#smart-arrow)' : undefined}
                  />
                ),
            )}
          </svg>
          {marks.map((r, i) => (
            <span
              key={i}
              aria-hidden
              className={cn(
                'pointer-events-none absolute',
                (!r.kind || r.kind === 'mark') &&
                  'border border-dashed border-white/90 bg-black/10',
                i === selected && 'border-media-guide',
              )}
              style={{
                left: r.x + '%',
                top: r.y + '%',
                width: r.width + '%',
                height: r.height + '%',
              }}
            >
              {r.kind === 'text' && (
                <span className="absolute top-1/2 left-0 bg-black/60 whitespace-pre-wrap text-white">
                  {r.instruction}
                </span>
              )}
              <span className="absolute top-0 right-0 grid size-5 place-items-center rounded-full bg-primary text-sm text-primary-foreground">
                {i + 1}
              </span>
            </span>
          ))}
        </button>
      </div>
    </div>
  )
}
