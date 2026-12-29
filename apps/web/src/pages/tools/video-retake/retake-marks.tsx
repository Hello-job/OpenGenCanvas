import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import {
  ArrowUpRight,
  Brush,
  Eraser,
  MapPin,
  Pause,
  Play,
  Redo2,
  Square,
  Type,
  Undo2,
} from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { cn } from '@opengencanvas/ui/lib/utils'
import { formatVideoTime, resolveVideoFrameTime } from '@/lib/media/video/frame'
import type { VideoAsset } from '@/types/video-tool'
import {
  annotatedVideoFrame,
  drawFrameMark,
  type FrameMark,
  type FramePoint,
  type FrameTool,
} from './frame-annotation'

const modes = [
  ['rectangle', '矩形', Square],
  ['brush', '画笔', Brush],
  ['arrow', '箭头', ArrowUpRight],
  ['text', '文字', Type],
  ['eraser', '橡皮擦', Eraser],
  ['pin', '标记', MapPin],
] as const
const colors = [
  ['#FF3355', '红色'],
  ['#FFC944', '黄色'],
  ['#66D675', '绿色'],
  ['#3EADFF', '蓝色'],
  ['#111111', '黑色'],
  ['#FFFFFF', '白色'],
] as const

type Props = {
  asset: VideoAsset
  range: [number, number]
  disabled: boolean
  onAdd: (file: File, time: number) => Promise<void>
  onBusyChange?: (busy: boolean) => void
  onDraftChange?: (drawing: boolean) => void
}

export function RetakeMarks(props: Props) {
  return <FrameEditor key={`${props.asset.id}:${props.range.join(',')}`} {...props} />
}

function FrameEditor({
  asset,
  range: [start, end],
  disabled,
  onAdd,
  onBusyChange,
  onDraftChange,
}: Props) {
  const video = useRef<HTMLVideoElement>(null)
  const overlay = useRef<HTMLCanvasElement>(null)
  const submitting = useRef(false)
  const exported = useRef<{ marks: FrameMark[]; count: number; time: number; file: File } | null>(
    null,
  )
  const lastFrame = Math.max(start, resolveVideoFrameTime('last', 0, end))
  const drawing = useRef<FrameMark | null>(null)
  const [preview, setPreview] = useState<FrameMark | null>(null)
  const [marks, setMarks] = useState<FrameMark[]>([])
  const [count, setCount] = useState(0)
  const [tool, setTool] = useState<FrameTool>('rectangle')
  const [color, setColor] = useState<string>(colors[0][0])
  const [text, setText] = useState('')
  const [time, setTime] = useState(start)
  const [playing, setPlaying] = useState(false)
  const [ready, setReady] = useState(false)
  const [size, setSize] = useState([asset.width, asset.height])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = disabled || busy || !ready
  const canDraw = !locked && (tool !== 'text' || !!text.trim()) && (tool !== 'eraser' || count > 0)

  useEffect(() => {
    onDraftChange?.(count > 0)
  }, [count, onDraftChange])

  useEffect(() => {
    const canvas = overlay.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    for (const mark of marks.slice(0, count)) drawFrameMark(ctx, mark)
    if (preview) drawFrameMark(ctx, preview)
  }, [count, marks, preview, size])

  function commit(mark: FrameMark) {
    setMarks([...marks.slice(0, count), mark])
    setCount(count + 1)
    setError('')
  }

  function reset() {
    exported.current = null
    drawing.current = null
    setPreview(null)
    setMarks([])
    setCount(0)
    setText('')
    setError('')
  }

  function point(event: PointerEvent<HTMLButtonElement>): FramePoint {
    const bounds = event.currentTarget.getBoundingClientRect()
    return {
      x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)) * size[0],
      y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height)) * size[1],
    }
  }

  function makeMark(p: FramePoint): FrameMark {
    return { tool, color, text: text.trim(), points: [p] }
  }

  function startMark(event: PointerEvent<HTMLButtonElement>) {
    if (!canDraw || !event.isPrimary || event.button !== 0 || video.current?.seeking) return
    video.current?.pause()
    const mark = makeMark(point(event))
    if (tool === 'pin' || tool === 'text') {
      commit(mark)
      return
    }
    drawing.current = mark
    setPreview(mark)
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function continueMark(event: PointerEvent<HTMLButtonElement>, finish: boolean) {
    const current = drawing.current
    if (!current || !event.isPrimary) return
    const points = tool === 'rectangle' || tool === 'arrow' ? [current.points[0]] : current.points
    const next = { ...current, points: [...points, point(event)] }
    if (finish) {
      drawing.current = null
      setPreview(null)
      if (
        (tool === 'rectangle' || tool === 'arrow') &&
        Math.hypot(next.points[0].x - next.points[1].x, next.points[0].y - next.points[1].y) < 1
      )
        return
      commit(next)
    } else {
      drawing.current = next
      setPreview(next)
    }
  }

  async function attach() {
    const player = video.current,
      canvas = overlay.current
    if (!player || !canvas || locked || submitting.current || !count) return
    submitting.current = true
    setBusy(true)
    onBusyChange?.(true)
    setError('')
    let uploading = false
    try {
      player.pause()
      const at = player.currentTime
      let saved = exported.current
      if (!saved || saved.marks !== marks || saved.count !== count || saved.time !== at) {
        const file = await annotatedVideoFrame(player, canvas)
        saved = { marks, count, time: at, file }
        exported.current = saved
      }
      uploading = true
      await onAdd(saved.file, at)
      reset()
    } catch (cause) {
      if (!uploading) setError(cause instanceof Error ? cause.message : '视频帧导出失败')
    } finally {
      submitting.current = false
      setBusy(false)
      onBusyChange?.(false)
    }
  }

  function togglePlay() {
    const player = video.current
    if (!player || count || busy) return
    if (!player.paused) {
      player.pause()
      return
    }
    if (player.currentTime >= lastFrame - 0.001 || player.currentTime < start)
      player.currentTime = start
    void player.play().catch(() => setError('视频无法播放'))
  }

  return (
    <section aria-label="视频帧标注" className="flex min-h-0 min-w-0 flex-col gap-2">
      <div className="flex min-h-0 justify-center overflow-hidden rounded-2xl bg-black">
        <div className="relative flex min-h-0 max-w-full">
          {/* User-provided clips have no separate captions track in the media asset contract. */}
          {/* oxlint-disable-next-line jsx-a11y/media-has-caption */}
          <video
            ref={video}
            aria-label="选段预览"
            src={asset.url}
            preload="auto"
            playsInline
            className="block max-h-[43dvh] max-w-full object-contain"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget
              setSize([v.videoWidth, v.videoHeight])
              v.currentTime = start
            }}
            onLoadedData={() => setReady(true)}
            onSeeking={() => setReady(false)}
            onSeeked={() => setReady(true)}
            onError={() => {
              setReady(false)
              setError('视频无法读取')
            }}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(e) => {
              const v = e.currentTarget
              if (!v.paused && v.currentTime >= lastFrame) {
                v.pause()
                v.currentTime = lastFrame
              }
              setTime(Math.min(lastFrame, Math.max(start, v.currentTime)))
            }}
          />
          <canvas
            ref={overlay}
            width={size[0]}
            height={size[1]}
            aria-hidden
            className="pointer-events-none absolute inset-0 size-full"
          />
          <button
            type="button"
            aria-label="在视频帧上绘制标注"
            disabled={!canDraw}
            className="absolute inset-0 cursor-crosshair touch-none disabled:cursor-default"
            onPointerDown={startMark}
            onPointerMove={(e) => continueMark(e, false)}
            onPointerUp={(e) => continueMark(e, true)}
            onPointerCancel={() => {
              drawing.current = null
              setPreview(null)
            }}
            onLostPointerCapture={() => {
              drawing.current = null
              setPreview(null)
            }}
            onClick={(e) => {
              if (e.detail || !canDraw) return
              video.current?.pause()
              const mark = makeMark({ x: size[0] * 0.45, y: size[1] * 0.45 })
              if (tool !== 'pin' && tool !== 'text')
                mark.points.push({ x: size[0] * 0.58, y: size[1] * 0.58 })
              commit(mark)
            }}
          />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <IconButton
          aria-label={playing ? '暂停选段' : '播放选段'}
          disabled={busy || !ready || !!count}
          onClick={togglePlay}
        >
          {playing ? <Pause /> : <Play />}
        </IconButton>
        <input
          type="range"
          min={start}
          max={lastFrame}
          step=".01"
          value={time}
          aria-label="选段内定位"
          disabled={busy || !!count}
          className="h-8 min-w-0 flex-1 accent-foreground"
          onChange={(e) => {
            const v = video.current
            if (v) {
              v.pause()
              v.currentTime = e.currentTarget.valueAsNumber
              setTime(v.currentTime)
            }
          }}
        />
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {formatVideoTime(time)} / {formatVideoTime(end)}
        </span>
      </div>
      <div
        role="group"
        aria-label="帧标注工具"
        className="flex flex-wrap items-center justify-center gap-0.5"
      >
        {modes.map(([id, label, Icon]) => (
          <Tooltip key={id} content={label}>
            <IconButton
              aria-label={label}
              aria-pressed={tool === id}
              disabled={locked}
              onClick={() => setTool(id)}
              className={cn(tool === id && 'bg-nav-active')}
            >
              <Icon />
            </IconButton>
          </Tooltip>
        ))}
        <IconButton
          aria-label="撤销"
          disabled={locked || count === 0}
          onClick={() => setCount(count - 1)}
        >
          <Undo2 />
        </IconButton>
        <IconButton
          aria-label="重做"
          disabled={locked || count === marks.length}
          onClick={() => setCount(count + 1)}
        >
          <Redo2 />
        </IconButton>
        <div role="group" aria-label="标注颜色" className="flex justify-center">
          {colors.map(([value, name]) => (
            <Tooltip key={value} content={name}>
              <IconButton
                aria-label={name}
                aria-pressed={value === color}
                disabled={locked}
                onClick={() => setColor(value)}
              >
                <span
                  style={{ backgroundColor: value }}
                  className={cn(
                    'size-3.5 rounded-full',
                    value === color && 'ring-1 ring-foreground ring-offset-2 ring-offset-popover',
                  )}
                />
              </IconButton>
            </Tooltip>
          ))}
        </div>
      </div>
      {tool === 'text' && (
        <Input
          aria-label="标注文字"
          placeholder="标注文字"
          value={text}
          maxLength={120}
          disabled={locked}
          onChange={(e) => setText(e.target.value)}
        />
      )}
      {error && <FormError>{error}</FormError>}
      {marks.length > 0 && (
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="ghost" disabled={busy} onClick={reset}>
            取消
          </Button>
          <Button size="sm" disabled={locked || !count} onClick={() => void attach()}>
            {busy ? '添加中' : '添加至输入框'}
          </Button>
        </div>
      )}
    </section>
  )
}
