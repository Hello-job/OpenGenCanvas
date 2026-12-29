import { canvasMessages } from '@/i18n/messages/canvas'
import { getDirectorAspectRatioValue } from '../../utils/aspect-ratio'
import { ChevronDown, ChevronUp, Columns2, GripVertical, X } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@opengencanvas/ui/components/ui/beui/select'
import { DirectorCameraPreview } from '@/pages/canvas/director/components/camera/camera-preview'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

export function DirectorPreviewMonitor({
  split,
  onSplit,
  panelOpen,
}: {
  split: boolean
  onSplit: () => void
  panelOpen: boolean
}) {
  const copy = canvasMessages.directorDesk.camera
  const project = useDirectorDeskSessionStore((s) => s.project)
  const [open, setOpen] = useState(true)
  const [width, setWidth] = useState(220)
  const [position, setPosition] = useState({ x: 0, y: 0 })
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{
    x: number
    y: number
    dx: number
    dy: number
    maxX: number
    maxY: number
    minX: number
    minY: number
  } | null>(null)
  const cameras = project?.objects.filter((o) => o.kind === 'camera') ?? []
  const camera = cameras.find((c) => c.id === project?.activeCameraId) ?? cameras[0]
  const visible = Boolean(camera && project)
  useEffect(() => {
    const parent = frame.current?.parentElement
    if (!visible || !parent) return
    const observer = new ResizeObserver(() => {
      const panel = frame.current
      if (!panel || !parent.clientWidth || !parent.clientHeight) return
      const minX = Math.min(0, panel.offsetWidth - parent.clientWidth)
      const maxY = Math.max(0, parent.clientHeight - panel.offsetHeight)
      setPosition((old) => {
        const x = Math.max(minX, Math.min(0, old.x))
        const y = Math.max(0, Math.min(maxY, old.y))
        return x === old.x && y === old.y ? old : { x, y }
      })
    })
    observer.observe(parent)
    return () => observer.disconnect()
  }, [visible, split])
  if (!camera || !project) return null
  function startMove(e: PointerEvent<HTMLButtonElement>) {
    const rect = frame.current?.getBoundingClientRect(),
      container = frame.current?.parentElement?.getBoundingClientRect()
    if (!rect || !container) return
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      dx: position.x,
      dy: position.y,
      minX: position.x + container.left - rect.left,
      maxX: position.x + container.right - rect.right,
      minY: position.y + container.top - rect.top,
      maxY: position.y + container.bottom - rect.bottom,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const aspect =
    getDirectorAspectRatioValue(project.aspectRatio ?? 'auto') ?? camera.framing?.aspect
  return (
    <div
      className={
        split
          ? 'relative flex min-h-0 min-w-0 flex-1 border-t border-border bg-inset sm:mt-(--camera-header) sm:border-t-0 sm:border-l'
          : '[container-type:size] pointer-events-none absolute top-24 right-3 bottom-16 left-16 z-10 md:top-14 md:right-(--monitor-right) ' +
            (panelOpen ? 'hidden md:block' : 'block')
      }
    >
      <div
        ref={frame}
        role="region"
        aria-label="机位预览"
        className={
          split
            ? 'pointer-events-auto relative flex min-w-0 flex-1 flex-col overflow-hidden'
            : 'group/preview pointer-events-auto relative ml-auto max-w-full overflow-hidden rounded-xl border border-border bg-panel shadow-panel'
        }
        style={
          split
            ? undefined
            : {
                width,
                maxWidth: aspect && open ? `min(100%, calc(100cqh * ${aspect}))` : undefined,
                transform: 'translate(' + position.x + 'px,' + position.y + 'px)',
              }
        }
      >
        <div
          className={
            open && !split
              ? 'absolute inset-x-0 top-0 z-10 flex h-10 items-center gap-1 bg-gradient-to-b from-black/65 to-transparent px-1 group-focus-within/preview:opacity-100 group-hover/preview:opacity-100 [@media(hover:hover)]:opacity-0'
              : 'flex h-10 items-center gap-1 bg-panel px-1'
          }
        >
          {split ? (
            <span className="px-2 text-xs text-muted-foreground">{copy.view}</span>
          ) : (
            <Button
              size="icon"
              variant="ghost"
              aria-label="拖动机位预览"
              className="cursor-move touch-none"
              onPointerDown={startMove}
              onPointerUp={() => {
                drag.current = null
              }}
              onLostPointerCapture={() => {
                drag.current = null
              }}
              onPointerMove={(e) => {
                const d = drag.current
                if (d)
                  setPosition({
                    x: Math.min(d.maxX, Math.max(d.minX, d.dx + e.clientX - d.x)),
                    y: Math.min(d.maxY, Math.max(d.minY, d.dy + e.clientY - d.y)),
                  })
              }}
              onKeyDown={(e) => {
                const panel = frame.current
                const parent = panel?.parentElement
                if (!panel || !parent) return
                if (e.key === 'Home') {
                  e.preventDefault()
                  setPosition({ x: 0, y: 0 })
                  return
                }
                const step = e.shiftKey ? 32 : 8
                const delta: Record<string, [number, number]> = {
                  ArrowLeft: [-step, 0],
                  ArrowRight: [step, 0],
                  ArrowUp: [0, -step],
                  ArrowDown: [0, step],
                }
                const movement = delta[e.key]
                if (!movement) return
                e.preventDefault()
                setPosition((p) => ({
                  x: Math.min(
                    0,
                    Math.max(panel.offsetWidth - parent.clientWidth, p.x + movement[0]),
                  ),
                  y: Math.max(
                    0,
                    Math.min(parent.clientHeight - panel.offsetHeight, p.y + movement[1]),
                  ),
                }))
              }}
            >
              <GripVertical className="size-3.5" />
            </Button>
          )}
          <Select
            value={camera.id}
            onValueChange={(id) => useDirectorDeskSessionStore.getState().setActiveCamera(id, true)}
          >
            <SelectTrigger
              aria-label="切换预览视角"
              className="h-7 min-h-7 max-w-52 min-w-8 flex-1 text-xs [&>span:first-child]:truncate"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {cameras.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {split ? (
            <Button
              variant="ghost"
              size="icon"
              className="ml-auto"
              aria-label={copy.exitSplit}
              onClick={onSplit}
            >
              <X className="size-4" />
            </Button>
          ) : (
            <Button
              size="icon"
              variant="ghost"
              aria-label={open ? '收起机位预览' : '展开机位预览'}
              aria-expanded={open}
              onClick={() => {
                setOpen(!open)
                setPosition({ x: 0, y: 0 })
              }}
            >
              {open ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
            </Button>
          )}
        </div>
        {(open || split) && (
          <div
            className={
              split
                ? '[container-type:size] relative flex flex-1 items-center justify-center overflow-hidden'
                : 'relative'
            }
          >
            <DirectorCameraPreview project={project} cameraObject={camera} split={split} />
            {!split && (
              <>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={copy.split}
                  title={copy.split}
                  className="absolute right-1 bottom-1 size-7 bg-black/60 opacity-70 hover:opacity-100 focus-visible:opacity-100 sm:opacity-0 sm:group-hover/preview:opacity-100"
                  onClick={onSplit}
                >
                  <Columns2 className="size-3.5" />
                </Button>
                <input
                  type="range"
                  aria-label="拖动调整预览大小"
                  min={200}
                  max={400}
                  value={width}
                  onChange={(e) => {
                    setWidth(Number(e.target.value))
                    setPosition({ x: 0, y: 0 })
                  }}
                  className="absolute bottom-0 left-2 h-3 w-[calc(100%-3rem)] cursor-ew-resize opacity-0 hover:opacity-100 focus-visible:opacity-100"
                />
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
