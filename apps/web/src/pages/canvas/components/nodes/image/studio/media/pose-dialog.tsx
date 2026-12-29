import { useCallback, useRef, useState, type PointerEvent } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Dialog, DialogContent, DialogTitle } from '@/pages/canvas/components/nodes/image/studio/ui'
import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import { canvasToBlob } from '../export/download'

type Point = { x: number; y: number }
const restPose: Point[] = [
  [300, 100],
  [300, 140],
  [255, 180],
  [230, 240],
  [345, 180],
  [370, 240],
  [300, 200],
  [270, 300],
  [260, 380],
  [330, 300],
  [340, 380],
].map(([x, y]) => ({ x, y }))
const bones = [
  [0, 1],
  [1, 2],
  [2, 3],
  [1, 4],
  [4, 5],
  [1, 6],
  [6, 7],
  [7, 8],
  [6, 9],
  [9, 10],
]
function paintPose(ctx: CanvasRenderingContext2D, points: Point[], color: string) {
  ctx.clearRect(0, 0, 600, 440)
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = 6
  ctx.lineCap = 'round'
  for (const [start, end] of bones) {
    ctx.beginPath()
    ctx.moveTo(points[start].x, points[start].y)
    ctx.lineTo(points[end].x, points[end].y)
    ctx.stroke()
  }
  ctx.beginPath()
  ctx.arc(points[0].x, points[0].y, 18, 0, 2 * Math.PI)
  ctx.fill()
}

export function PoseDialog({
  onInsert,
  onClose,
}: {
  onInsert: (file: File) => Promise<void>
  onClose: () => void
}) {
  const toast = useNotifications()
  const { t } = useI18n()
  const [points, setPoints] = useState(restPose)
  const [color, setColor] = useState('red')
  const [selected, setSelected] = useState<number[]>([])
  const [box, setBox] = useState<{ start: Point; end: Point } | null>(null)
  const [busy, setBusy] = useState(false)
  const drag = useRef<{
    origin: Point
    initial: Point[]
    ids: number[]
    box: boolean
  } | null>(null)

  // 弹窗内容通过 Portal 挂载，画布就绪时直接绘制初始预览。
  const drawPreview = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      const ctx = canvas?.getContext('2d')
      if (!ctx) return
      paintPose(ctx, points, color)
      points.forEach(({ x, y }, i) => {
        ctx.beginPath()
        ctx.arc(x, y, 5, 0, Math.PI * 2)
        ctx.fillStyle = selected.includes(i) ? '#ff6b6b' : '#4caf50'
        ctx.fill()
      })
      if (box) {
        ctx.strokeStyle = '#2196f3'
        ctx.lineWidth = 1
        ctx.strokeRect(box.start.x, box.start.y, box.end.x - box.start.x, box.end.y - box.start.y)
      }
    },
    [points, color, selected, box],
  )
  const pointer = (event: PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) * 600) / rect.width,
      y: ((event.clientY - rect.top) * 440) / rect.height,
    }
  }
  const insert = async () => {
    setBusy(true)
    try {
      const output = document.createElement('canvas')
      output.width = 600
      output.height = 440
      const ctx = output.getContext('2d')
      if (!ctx) throw new Error()
      paintPose(ctx, points, color)
      const blob = await canvasToBlob(output, 'image/png')
      if (!blob) throw new Error()
      await onInsert(new File([blob], 'pose.png', { type: 'image/png' }))
      onClose()
    } catch {
      toast.error(t('canvas.imageEditor.uploadError'))
      setBusy(false)
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose()
      }}
    >
      <DialogContent
        className="max-h-[95dvh] max-w-[690px] overflow-y-auto p-6"
        aria-describedby={undefined}
      >
        <DialogTitle className="text-center text-sm font-semibold">
          {t('canvas.imageEditor.pose')}
        </DialogTitle>
        <div className="relative mt-4">
          <canvas
            ref={drawPreview}
            width={600}
            height={440}
            aria-label={t('canvas.imageEditor.pose')}
            className="block w-full touch-none rounded-dialog border border-line bg-linear-to-b from-background to-slate-500/20"
            onPointerDown={(e) => {
              if (busy || e.button !== 0) return
              const origin = pointer(e)
              const index = points.findIndex(
                (p) => Math.hypot(p.x - origin.x, p.y - origin.y) <= 13,
              )
              const multi = e.ctrlKey || e.metaKey
              let ids = selected
              if (index < 0) {
                if (!multi) ids = []
              } else if (multi) {
                ids = selected.includes(index)
                  ? selected.filter((id) => id !== index)
                  : [...selected, index]
              } else if (!selected.includes(index)) {
                ids = [index]
              }
              setSelected(ids)
              drag.current = { origin, initial: points, ids, box: index < 0 }
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={(e) => {
              const state = drag.current
              if (!state) return
              const end = pointer(e)
              if (state.box) {
                setBox({ start: state.origin, end })
                const inside = points.flatMap((p, i) =>
                  (p.x - state.origin.x) * (p.x - end.x) <= 0 &&
                  (p.y - state.origin.y) * (p.y - end.y) <= 0
                    ? [i]
                    : [],
                )
                setSelected([...new Set([...state.ids, ...inside])])
              } else {
                setPoints(
                  state.initial.map((p, i) =>
                    state.ids.includes(i)
                      ? {
                          x: Math.max(0, Math.min(600, p.x + end.x - state.origin.x)),
                          y: Math.max(0, Math.min(440, p.y + end.y - state.origin.y)),
                        }
                      : p,
                  ),
                )
              }
            }}
            onLostPointerCapture={() => {
              drag.current = null
              setBox(null)
            }}
          />
          <div className="absolute top-3 right-3 flex gap-2">
            {(['red', 'blue', 'green', 'yellow'] as const).map((value) => (
              <button
                type="button"
                key={value}
                aria-label={t(`canvas.imageEditor.${value}`)}
                aria-pressed={color === value}
                onClick={() => setColor(value)}
                className="size-6 rounded-full border border-line aria-pressed:ring-2 aria-pressed:ring-foreground"
                style={{ backgroundColor: value }}
              />
            ))}
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setPoints(restPose)
              setSelected([])
            }}
          >
            {t('canvas.imageEditor.resetPose')}
          </Button>
          <Button size="sm" disabled={busy} onClick={() => void insert()}>
            {t(busy ? 'canvas.imageEditor.processing' : 'canvas.imageEditor.insertPose')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
