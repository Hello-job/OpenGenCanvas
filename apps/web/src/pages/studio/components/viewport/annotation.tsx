import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Check, Circle, Pencil, Square, Type, Undo2 } from 'lucide-react'
import { StudioDialog } from '@/pages/studio/components/dialog'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { uploadStudioAsset } from '@/pages/studio/services/studios'
import type { StudioAsset } from '@/types/studio'

type Point = [number, number]
type Mark = {
  kind: 'pen' | 'arrow' | 'rect' | 'circle' | 'text'
  points: Point[]
  color: string
  text?: string
}
export function StudioAnnotation({
  projectId,
  blob,
  onClose,
  onAttach,
}: {
  projectId: string
  blob: Blob | null
  onClose: () => void
  onAttach: (asset: StudioAsset) => void
}) {
  const [url, setUrl] = useState(''),
    [marks, setMarks] = useState<Mark[]>([]),
    [tool, setTool] = useState<Mark['kind']>('pen'),
    [color, setColor] = useState('#facc15'),
    [text, setText] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const drawing = useRef<Mark | null>(null),
    image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    if (!blob) return
    const next = URL.createObjectURL(blob)
    setUrl(next)
    setMarks([])
    setError('')
    return () => URL.revokeObjectURL(next)
  }, [blob])
  function point(event: React.PointerEvent<SVGSVGElement>): Point {
    const r = event.currentTarget.getBoundingClientRect()
    return [
      ((event.clientX - r.left) / r.width) * 1000,
      ((event.clientY - r.top) / r.height) * 1000,
    ]
  }
  async function attach() {
    if (!image.current || busy) return
    setBusy(true)
    setError('')
    try {
      const canvas = document.createElement('canvas')
      canvas.width = image.current.naturalWidth
      canvas.height = image.current.naturalHeight
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(image.current, 0, 0)
      ctx.scale(canvas.width / 1000, canvas.height / 1000)
      for (const mark of marks) {
        const a = mark.points[0],
          b = mark.points.at(-1)!
        ctx.strokeStyle = mark.color
        ctx.fillStyle = mark.color
        ctx.lineWidth = 3
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.beginPath()
        if (mark.kind === 'text') {
          ctx.font = '24px sans-serif'
          ctx.fillText(mark.text ?? '', ...a)
        } else if (mark.kind === 'rect') ctx.rect(a[0], a[1], b[0] - a[0], b[1] - a[1])
        else if (mark.kind === 'circle')
          ctx.ellipse(
            (a[0] + b[0]) / 2,
            (a[1] + b[1]) / 2,
            Math.abs(b[0] - a[0]) / 2,
            Math.abs(b[1] - a[1]) / 2,
            0,
            0,
            Math.PI * 2,
          )
        else {
          ctx.moveTo(...a)
          for (const p of mark.points.slice(1)) ctx.lineTo(...p)
          if (mark.kind === 'arrow') {
            const angle = Math.atan2(b[1] - a[1], b[0] - a[0])
            ctx.moveTo(b[0] - 15 * Math.cos(angle - 0.5), b[1] - 15 * Math.sin(angle - 0.5))
            ctx.lineTo(...b)
            ctx.lineTo(b[0] - 15 * Math.cos(angle + 0.5), b[1] - 15 * Math.sin(angle + 0.5))
          }
        }
        ctx.stroke()
      }
      const png = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (result) => (result ? resolve(result) : reject(new Error('标注导出失败'))),
          'image/png',
        ),
      )
      const asset = await uploadStudioAsset(
        projectId,
        new File([png], 'annotation.png', { type: 'image/png' }),
        crypto.randomUUID(),
      )
      onAttach(asset)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : '标注上传失败')
    } finally {
      setBusy(false)
    }
  }
  return (
    <StudioDialog
      title="标注"
      open={!!blob}
      onOpenChange={onClose}
      className="w-[1100px]"
      locked={busy}
    >
      <div className="flex flex-wrap items-center gap-1 border-b border-line px-3 py-2">
        {(
          [
            [Pencil, 'pen', '画笔'],
            [ArrowUpRight, 'arrow', '箭头'],
            [Square, 'rect', '矩形'],
            [Circle, 'circle', '圆形'],
            [Type, 'text', '文字'],
          ] as const
        ).map(([Icon, kind, label]) => (
          <IconButton
            key={kind}
            aria-label={label}
            aria-pressed={tool === kind}
            className={tool === kind ? 'bg-contrast/10' : ''}
            onClick={() => setTool(kind)}
          >
            <Icon />
          </IconButton>
        ))}
        <input
          type="color"
          aria-label="标注颜色"
          value={color}
          onChange={(event) => setColor(event.currentTarget.value)}
          className="mx-2 h-8 w-8 border-0 bg-transparent"
        />
        {tool === 'text' && (
          <Input
            aria-label="标注文字"
            value={text}
            maxLength={120}
            onChange={(event) => setText(event.currentTarget.value)}
            className="h-8 w-40 text-sm"
          />
        )}
        <IconButton
          aria-label="撤销标注"
          disabled={!marks.length}
          onClick={() => setMarks((old) => old.slice(0, -1))}
        >
          <Undo2 />
        </IconButton>
        <IconButton
          aria-label="附加到对话"
          disabled={busy || !url}
          className="ml-auto"
          onClick={() => {
            void attach()
          }}
        >
          <Check />
        </IconButton>
      </div>
      {error && <FormError>{error}</FormError>}
      <div className="overflow-auto bg-workspace p-3">
        <div className="relative mx-auto w-fit max-w-full">
          <img
            ref={image}
            src={url || undefined}
            alt="当前场景"
            className="max-h-[65dvh] max-w-full object-contain"
          />
          <svg
            role="img"
            aria-label="场景标注画板"
            className="absolute inset-0 size-full cursor-crosshair touch-none"
            viewBox="0 0 1000 1000"
            preserveAspectRatio="none"
            onPointerDown={(event) => {
              if (busy || event.button !== 0) return
              event.currentTarget.setPointerCapture(event.pointerId)
              const mark: Mark = {
                kind: tool,
                points: [point(event)],
                color,
                ...(tool === 'text' ? { text } : {}),
              }
              drawing.current = mark
              setMarks((old) => [...old, mark])
            }}
            onPointerMove={(event) => {
              const mark = drawing.current
              if (!mark || tool === 'text') return
              const p = point(event)
              const next = {
                ...mark,
                points: tool === 'pen' ? [...mark.points, p] : [mark.points[0], p],
              }
              drawing.current = next
              setMarks((old) => [...old.slice(0, -1), next])
            }}
            onPointerUp={() => {
              drawing.current = null
            }}
            onPointerCancel={() => {
              drawing.current = null
            }}
          >
            {marks.map((mark, index) => {
              const a = mark.points[0],
                b = mark.points.at(-1)!,
                angle = Math.atan2(b[1] - a[1], b[0] - a[0])
              return (
                <g
                  key={index}
                  stroke={mark.color}
                  strokeWidth={3}
                  fill="none"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  {mark.kind === 'text' ? (
                    <text x={a[0]} y={a[1]} fill={mark.color} stroke="none" fontSize={24}>
                      {mark.text}
                    </text>
                  ) : mark.kind === 'rect' ? (
                    <rect
                      x={Math.min(a[0], b[0])}
                      y={Math.min(a[1], b[1])}
                      width={Math.abs(b[0] - a[0])}
                      height={Math.abs(b[1] - a[1])}
                    />
                  ) : mark.kind === 'circle' ? (
                    <ellipse
                      cx={(a[0] + b[0]) / 2}
                      cy={(a[1] + b[1]) / 2}
                      rx={Math.abs(b[0] - a[0]) / 2}
                      ry={Math.abs(b[1] - a[1]) / 2}
                    />
                  ) : (
                    <>
                      <polyline points={mark.points.map((p) => p.join(',')).join(' ')} />
                      {mark.kind === 'arrow' && (
                        <polyline
                          points={`${b[0] - 15 * Math.cos(angle - 0.5)},${b[1] - 15 * Math.sin(angle - 0.5)} ${b.join(',')} ${b[0] - 15 * Math.cos(angle + 0.5)},${b[1] - 15 * Math.sin(angle + 0.5)}`}
                        />
                      )}
                    </>
                  )}
                </g>
              )
            })}
          </svg>
        </div>
      </div>
    </StudioDialog>
  )
}
