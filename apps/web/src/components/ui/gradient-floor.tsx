import { useEffect, useId, useRef, type Ref } from 'react'
import { gradientFloorPalettes, type GradientFloorPalette } from '@/constants/gradient-floor'
import { cn } from '@opengencanvas/ui/lib/utils'

// Independent SVG reconstruction; no AffectUI Pro source or geometry is included.
function wave(phase: number, light: boolean) {
  const points = Array.from({ length: 9 }, (_, index) => [
    index * 150,
    125 + 48 * Math.sin(index * 1.7 + 0.4) + 34 * Math.sin(phase + index * 0.8) + (light ? 12 : 0),
  ])
  let path = `M -80 ${points[0][1].toFixed(2)} L 0 ${points[0][1].toFixed(2)}`
  for (let index = 1; index < points.length; index++) {
    const [x0, y0] = points[index - 1]
    const [x, y] = points[index]
    const mid = (x0 + x) / 2
    path += ` C ${mid} ${y0.toFixed(2)} ${mid} ${y.toFixed(2)} ${x} ${y.toFixed(2)}`
  }
  return `${path} L 1280 480 L -80 480 Z`
}

/** A decorative, finite entrance pulse. Toggle active off/on to replay without remounting content. */
export function GradientFloor({
  active = true,
  palette = 'original',
  duration = 2600,
  className,
}: {
  active?: boolean
  palette?: GradientFloorPalette
  /** Total entrance, hold and fade time in milliseconds. Non-positive values disable the pulse. */
  duration?: number
  className?: string
}) {
  const root = useRef<HTMLDivElement>(null)
  const colorPath = useRef<SVGPathElement>(null)
  const lightPath = useRef<SVGPathElement>(null)

  useEffect(() => {
    const element = root.current
    if (!element || !active || !Number.isFinite(duration) || duration <= 0) return
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const layers = element.querySelectorAll<HTMLElement>('[data-floor-drift]')
    let frame = 0
    let started: number | null = null
    let last = 0
    const hide = () => {
      cancelAnimationFrame(frame)
      element.hidden = true
      element.style.opacity = '0'
    }
    const tick = (now: number) => {
      started ??= now
      const elapsed = now - started
      if (elapsed >= duration || document.hidden) {
        hide()
        return
      }
      if (now - last >= 32) {
        last = now
        const enter = Math.min(1, elapsed / Math.min(400, duration * 0.2))
        const leave = Math.min(1, (duration - elapsed) / Math.min(1100, duration * 0.45))
        element.style.opacity = `${enter * leave * (2 - leave)}`
        const phase = (elapsed / 3000) * Math.PI * 2
        colorPath.current?.setAttribute('d', wave(phase, false))
        lightPath.current?.setAttribute('d', wave(phase, true))
        layers.forEach((layer, index) => {
          const drift = Math.sin((elapsed / 2500) * Math.PI * 2)
          layer.style.transform = `translate(${drift * (index ? 2.8 : 4)}cqw, ${drift * -0.6}cqw) scale(${1 + drift * 0.025}, ${1 + drift * 0.035})`
        })
      }
      frame = requestAnimationFrame(tick)
    }
    // Reduced motion skips this decorative flash entirely, including a preference change mid-pulse.
    const preferenceChanged = () => {
      if (motion.matches) hide()
    }
    if (!motion.matches) {
      element.hidden = false
      frame = requestAnimationFrame(tick)
    }
    motion.addEventListener('change', preferenceChanged)
    return () => {
      hide()
      motion.removeEventListener('change', preferenceChanged)
    }
  }, [active, duration])

  return (
    <div
      ref={root}
      hidden
      aria-hidden="true"
      data-slot="gradient-floor"
      data-palette={palette}
      className={cn(
        '[container-type:inline-size] pointer-events-none absolute inset-x-0 bottom-0 isolate z-10 h-[min(260px,55%)] overflow-hidden [mask-image:linear-gradient(transparent,black_28%)]',
        className,
      )}
      style={{ opacity: 0 }}
    >
      <GradientFloorLayers palette={palette} colorPath={colorPath} lightPath={lightPath} />
    </div>
  )
}

/** Shared artwork. The host controls the lifetime and motion of the two layers. */
export function GradientFloorLayers({
  palette = 'original',
  phase = 0,
  colorPath,
  lightPath,
}: {
  palette?: GradientFloorPalette
  phase?: number
  colorPath?: Ref<SVGPathElement>
  lightPath?: Ref<SVGPathElement>
}) {
  const id = `floor-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const colors = gradientFloorPalettes[palette]
  return (
    <>
      <div
        data-floor-layer="color"
        className="absolute -bottom-[28cqw] -left-[25cqw] h-[55cqw] w-[150cqw]"
      >
        <div data-floor-drift className="absolute inset-0 origin-[50%_70%]">
          <svg
            aria-hidden="true"
            viewBox="0 0 1200 480"
            preserveAspectRatio="none"
            className="block size-1/4 origin-top-left scale-[4] overflow-visible blur-[1.6cqw]"
          >
            <defs>
              <linearGradient
                id={id}
                x1="0"
                y1="105"
                x2="0"
                y2="265"
                gradientUnits="userSpaceOnUse"
              >
                <stop stopColor={colors[0]} />
                <stop offset="0.3" stopColor={colors[1]} />
                <stop offset="0.68" stopColor={colors[2]} />
              </linearGradient>
            </defs>
            <path ref={colorPath} d={wave(phase, false)} fill={`url(#${id})`} />
          </svg>
        </div>
      </div>
      <div
        data-floor-layer="light"
        className="absolute -bottom-[23cqw] -left-[14cqw] h-[46cqw] w-[128cqw] mix-blend-plus-lighter"
      >
        <div data-floor-drift className="absolute inset-0 origin-[50%_70%]">
          <svg
            aria-hidden="true"
            viewBox="0 0 1200 480"
            preserveAspectRatio="none"
            className="block size-1/4 origin-top-left scale-[4] overflow-visible blur-[1.35cqw]"
          >
            <path ref={lightPath} d={wave(phase, true)} fill="#fff" fillOpacity="0.4" />
          </svg>
        </div>
      </div>
    </>
  )
}
