import { ChevronDown, ChevronUp, Columns2, GripVertical } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@openmera/ui/components/ui/beui/select'
import { DirectorCameraPreview } from '@/pages/canvas/director/components/camera/camera-preview'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

export function DirectorPreviewMonitor() {
  const project = useDirectorDeskSessionStore((s) => s.project)
  const [previewId, setPreviewId] = useState('')
  const [open, setOpen] = useState(true)
  const [split, setSplit] = useState(false)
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
  const camera = cameras.find((c) => c.id === (previewId || project?.activeCameraId)) ?? cameras[0]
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
  }, [visible])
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
  return (
    <div
      ref={frame}
      role="region"
      aria-label="机位预览"
      className={
        split
          ? 'pointer-events-auto absolute inset-y-0 right-0 flex w-1/2 min-w-56 flex-col overflow-hidden rounded-xl border border-border bg-panel shadow-panel'
          : 'pointer-events-auto relative ml-auto max-w-full overflow-hidden rounded-xl border border-border bg-panel shadow-panel'
      }
      style={
        split
          ? undefined
          : { width, transform: 'translate(' + position.x + 'px,' + position.y + 'px)' }
      }
    >
      <div
        className={
          open && !split
            ? 'absolute inset-x-0 top-0 z-10 flex h-10 items-center gap-1 bg-gradient-to-b from-black/65 to-transparent px-1'
            : 'flex h-10 items-center gap-1 bg-panel px-1'
        }
      >
        <Button
          size="icon"
          variant="ghost"
          aria-label="拖动机位预览"
          className="cursor-move touch-none"
          disabled={split}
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
              x: Math.min(0, Math.max(panel.offsetWidth - parent.clientWidth, p.x + movement[0])),
              y: Math.max(0, Math.min(parent.clientHeight - panel.offsetHeight, p.y + movement[1])),
            }))
          }}
        >
          <GripVertical className="size-3.5" />
        </Button>
        <Select value={camera.id} onValueChange={setPreviewId}>
          <SelectTrigger aria-label="切换预览视角" className="h-8 min-h-8 min-w-8 flex-1">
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
        <Button
          size="icon"
          variant="ghost"
          aria-label={split ? '退出分屏预览' : '分屏预览'}
          aria-pressed={split}
          onClick={() => {
            setSplit(!split)
            setOpen(true)
            setPosition({ x: 0, y: 0 })
          }}
        >
          <Columns2 className="size-3.5" />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          aria-label={open ? '收起机位预览' : '展开机位预览'}
          aria-expanded={open}
          onClick={() => {
            setOpen(!open)
            setSplit(false)
            setPosition({ x: 0, y: 0 })
          }}
        >
          {open ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </Button>
      </div>
      {open && (
        <div className={split ? 'relative flex flex-1 items-center bg-black' : 'relative'}>
          <DirectorCameraPreview project={project} cameraObject={camera} />
          {!split && (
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
              className="absolute inset-x-2 bottom-0 h-3 w-[calc(100%-1rem)] cursor-ew-resize opacity-0 hover:opacity-100 focus-visible:opacity-100"
            />
          )}
        </div>
      )}
    </div>
  )
}
