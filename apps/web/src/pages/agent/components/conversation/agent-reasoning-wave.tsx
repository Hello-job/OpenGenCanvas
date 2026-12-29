import { useEffect, useRef } from 'react'
import { useIsPresent } from 'motion/react'

const tau = Math.PI * 2

// Repeatable positions keep the reduced-motion frame stable when the menu reopens.
function samples() {
  let state = 786
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 4294967296
  }
}

function makeGrain(ctx: CanvasRenderingContext2D) {
  const tile = document.createElement('canvas')
  tile.width = tile.height = 64
  const paint = tile.getContext('2d')
  if (!paint) return null
  const random = samples()
  const pixels = paint.createImageData(64, 64)
  for (let i = 0; i < pixels.data.length; i += 4) {
    const shade = random() < 0.5 ? 0 : 255
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = shade
    pixels.data[i + 3] = random() * 7
  }
  paint.putImageData(pixels, 0, 0)
  return ctx.createPattern(tile, 'repeat')
}

function makeDots(width: number) {
  const random = samples()
  // Stagger three independently moving layers so the dots never all bunch up.
  const perLayer = Math.max(1, Math.round(width / 26))
  return Array.from({ length: perLayer * 3 }, (_, i) => ({
    start: (Math.floor(i / 3) + 0.1 + random() * 0.8) / perLayer,
    speed: 15 + (i % 3) * 10,
    phase: random() * tau,
    y: 0.21 + random() * 0.58,
    radius: 0.64 + random() * 0.68,
  }))
}

function drawFlow(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  dots: ReturnType<typeof makeDots>,
  grain: CanvasPattern | null,
  agentColor: string,
  time: number,
) {
  const phase = (time * tau) / 9
  const gradient = ctx.createLinearGradient(0, 0, width, 0)
  gradient.addColorStop(0, '#2bbfa0')
  gradient.addColorStop(0.16 + 0.055 * Math.sin(phase), agentColor)
  gradient.addColorStop(0.38 + 0.07 * Math.sin(phase * 1.4), '#099e97')
  gradient.addColorStop(0.6 + 0.09 * Math.sin(phase), '#056d80')
  gradient.addColorStop(0.86 + 0.06 * Math.sin(phase * 1.6), '#108ba0')
  gradient.addColorStop(1, '#105f7c')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, height)

  // Soft pools of light move at different speeds from the foreground dots.
  function haze(x: number, y: number, color: string) {
    ctx.save()
    ctx.translate(x * width, y * height)
    ctx.scale(width * 0.32, height * 1.4)
    const tint = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
    tint.addColorStop(0, color)
    tint.addColorStop(1, color.slice(0, 7) + '00')
    ctx.fillStyle = tint
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  }
  haze(0.06 + 0.13 * Math.sin(phase * 1.4), 0.28 * Math.sin(phase), '#9af5d467')
  haze(0.67 + 0.16 * Math.sin(phase * 1.6), 1 + 0.23 * Math.sin(phase * 2), '#44dded62')

  if (grain) {
    ctx.save()
    ctx.resetTransform()
    ctx.fillStyle = grain
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.restore()
  }

  ctx.fillStyle = '#fff'
  for (const dot of dots) {
    const progress = (dot.start + (time * dot.speed) / width) % 1
    const y = height * (dot.y + Math.sin(dot.phase + time * 1.4) * 0.085)
    const opacity = 0.66 + 0.32 * Math.sin(dot.phase + time * 1.9)
    ctx.globalAlpha = opacity * Math.min(1, progress * 24, (1 - progress) * 24)
    ctx.beginPath()
    ctx.arc(progress * width, y, dot.radius, 0, tau)
    ctx.fill()
  }
  ctx.globalAlpha = 1
}

export function AgentReasoningWave({ active }: { active: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const elapsed = useRef(0)
  const present = useIsPresent()

  useEffect(() => {
    const surface = canvas.current
    if (!surface || !active || !present) return
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    const agentColor = getComputedStyle(surface).color
    let frame = 0
    let grain: CanvasPattern | null = null
    let visible = true
    let previous = 0
    const sync = () => {
      cancelAnimationFrame(frame)
      const { clientWidth: width, clientHeight: height } = surface
      if (document.hidden || !visible || !width || !height) return
      const ctx = surface.getContext('2d')
      if (!ctx) return
      const ratio = Math.min(window.devicePixelRatio || 1, 2)
      const pixelWidth = Math.round(width * ratio)
      const pixelHeight = Math.round(height * ratio)
      if (surface.width !== pixelWidth) surface.width = pixelWidth
      if (surface.height !== pixelHeight) surface.height = pixelHeight
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      grain ??= makeGrain(ctx)
      const dots = makeDots(width)
      const draw = (seconds: number) =>
        drawFlow(ctx, width, height, dots, grain, agentColor, seconds)
      if (preference.matches) {
        draw(0)
        return
      }
      const tick = (now: number) => {
        if (now - previous >= 1000 / 60 - 1) {
          elapsed.current += Math.min((now - previous) / 1000, 0.05)
          previous = now
          draw(elapsed.current)
        }
        frame = requestAnimationFrame(tick)
      }
      draw(elapsed.current)
      previous = performance.now()
      frame = requestAnimationFrame(tick)
    }
    const resize = new ResizeObserver(sync)
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      sync()
    })
    resize.observe(surface)
    observer.observe(surface)
    document.addEventListener('visibilitychange', sync)
    preference.addEventListener('change', sync)
    sync()
    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      observer.disconnect()
      document.removeEventListener('visibilitychange', sync)
      preference.removeEventListener('change', sync)
    }
  }, [active, present])

  return (
    <canvas
      ref={canvas}
      aria-hidden="true"
      data-slot="reasoning-wave"
      className="pointer-events-none block size-full bg-[linear-gradient(90deg,#2bbfa0,currentColor_16%,#099e97_38%,#056d80_60%,#108ba0_86%,#105f7c)] text-creation-agent"
    />
  )
}
