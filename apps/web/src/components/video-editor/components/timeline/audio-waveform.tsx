import { motion, useTransform, type MotionValue } from 'motion/react'
import { useEffect, useMemo, useRef } from 'react'

const PLACEHOLDER_HEIGHTS = [0.18, 0.3, 0.5, 0.38, 0.62, 0.26, 0.72, 0.34, 0.46, 0.22, 0.58, 0.32]

function drawWaveform(
  canvas: HTMLCanvasElement,
  peaks: number[],
  color: string,
  fixed: boolean,
  rms?: number[],
) {
  const width = canvas.clientWidth
  const height = canvas.clientHeight
  if (width === 0 || height === 0) return

  const pixelRatio = window.devicePixelRatio || 1
  canvas.width = Math.round(width * pixelRatio)
  canvas.height = Math.round(height * pixelRatio)

  const context = canvas.getContext('2d')
  if (!context) return

  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0)
  context.clearRect(0, 0, width, height)

  const centerY = height / 2
  context.fillStyle = color

  if (fixed) {
    // 时间线沿中线上下绘制连续包络，低矮的原声条也能区分静音和强音。
    const scale = Math.min(height - 6, height * 0.8) / 2
    const fill = (levels: number[], opacity: number) => {
      const step = width / levels.length
      context.globalAlpha = opacity
      context.beginPath()
      context.moveTo(0, centerY)
      for (let i = 0; i < levels.length; i++)
        context.lineTo((i + 0.5) * step, centerY - Math.max(0.5, levels[i] * scale))
      context.lineTo(width, centerY)
      for (let i = levels.length - 1; i >= 0; i--)
        context.lineTo((i + 0.5) * step, centerY + Math.max(0.5, levels[i] * scale))
      context.fill()
    }
    fill(peaks, rms ? 0.35 : 1)
    if (rms) fill(rms, 1)
    return
  }

  const barWidth = Math.max(2, width / peaks.length - 1.4)
  const gap = Math.max(1, width / peaks.length - barWidth)
  peaks.forEach((peak, index) => {
    const normalizedPeak = Math.max(0.08, peak)
    const barHeight = Math.max(6, normalizedPeak * (height - 10))
    const x = index * (barWidth + gap)
    const y = centerY - barHeight / 2

    context.beginPath()
    context.roundRect(x, y, barWidth, barHeight, barWidth / 2)
    context.fill()
  })
}

export function AudioWaveform({
  peaks,
  rms,
  progress,
  timeLabel,
  fixed = false,
}: {
  peaks: number[]
  rms?: number[]
  progress: MotionValue<number>
  timeLabel?: string
  fixed?: boolean
}) {
  const containerRef = useRef<HTMLSpanElement | null>(null)
  const baseCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const playedCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const sourcePeaks = useMemo(
    () =>
      peaks.length > 0
        ? peaks
        : Array.from(
            { length: 120 },
            (_, index) => PLACEHOLDER_HEIGHTS[index % PLACEHOLDER_HEIGHTS.length] ?? 0.12,
          ),
    [peaks],
  )
  const progressClip = useTransform(
    progress,
    (value) => `inset(0 ${Math.max(0, 1 - value) * 100}% 0 0)`,
  )
  const trackX = useTransform(progress, (value) => `${(0.5 - value) * 100}%`)

  useEffect(() => {
    const container = containerRef.current
    const baseCanvas = baseCanvasRef.current
    const playedCanvas = playedCanvasRef.current
    if (!container || !baseCanvas || !playedCanvas) return

    const draw = () => {
      drawWaveform(
        baseCanvas,
        sourcePeaks,
        fixed ? getComputedStyle(baseCanvas).color : 'rgba(255, 255, 255, 0.18)',
        fixed,
        rms,
      )
      drawWaveform(playedCanvas, sourcePeaks, getComputedStyle(playedCanvas).color, fixed, rms)
    }
    draw()

    const observer = new ResizeObserver(draw)
    observer.observe(container)
    return () => observer.disconnect()
  }, [sourcePeaks, rms, fixed])

  return (
    <span ref={containerRef} className="pointer-events-none absolute inset-0 overflow-hidden">
      <motion.span className="absolute inset-0" style={fixed ? undefined : { x: trackX }}>
        <canvas ref={baseCanvasRef} className="absolute inset-0 size-full text-muted-foreground" />
        <motion.canvas
          ref={playedCanvasRef}
          className="absolute inset-0 size-full text-foreground"
          style={{ clipPath: progressClip }}
        />
      </motion.span>
      {!fixed && (
        <span className="absolute top-2 bottom-7 left-1/2 w-[2px] -translate-x-1/2 rounded-full bg-foreground shadow-[0_0_12px] shadow-foreground/25" />
      )}
      {timeLabel ? (
        <span className="absolute bottom-0 left-1/2 -translate-x-1/2 rounded-full bg-primary px-2 py-0.5 text-[11px] leading-4 font-semibold text-primary-foreground shadow-[0_4px_12px] shadow-black/20">
          {timeLabel}
        </span>
      ) : null}
    </span>
  )
}
