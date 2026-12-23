import { useEffect, useRef } from 'react'
import { useIsPresent } from 'motion/react'

import { createFragmentRenderer } from '@/lib/graphics/fragment-renderer'

// Continuous, spatially warped color fields. No images or frame crossfades.
const fragmentSource = `
precision highp float;
uniform vec2 resolution;
uniform float time;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(cell), hash(cell + vec2(1.0, 0.0)), u.x),
    mix(hash(cell + vec2(0.0, 1.0)), hash(cell + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float flow(vec2 p) {
  return noise(p) * 0.57 + noise(p * 2.03 + 4.7) * 0.28 + noise(p * 4.07 + 9.2) * 0.15;
}

float cloud(vec2 p, vec2 center, vec2 radius) {
  vec2 q = (p - center) / radius;
  return exp(-dot(q, q) * 1.8);
}

void main() {
  vec2 uv = gl_FragCoord.xy / resolution;
  float t = time;
  vec2 warp = vec2(
    flow(uv * vec2(3.5, 2.2) + vec2(-t * 0.19, t * 0.13)),
    flow(uv * vec2(3.1, 2.6) + vec2(t * 0.16, -t * 0.17) + 7.3)
  ) - 0.5;
  vec2 p = uv + warp * vec2(0.22, 0.48);

  vec2 blue = vec2(0.12 + 0.07 * sin(t * 0.45), 0.35 + 0.24 * cos(t * 0.62));
  vec2 violet = vec2(0.35 + 0.09 * cos(t * 0.37 + 0.9), 0.65 + 0.23 * sin(t * 0.55 + 1.2));
  vec2 pink = vec2(0.63 + 0.10 * sin(t * 0.51 + 0.8), 0.64 + 0.26 * cos(t * 0.42 + 2.0));
  vec2 coral = vec2(0.92 + 0.05 * cos(t * 0.36), 0.24 + 0.20 * sin(t * 0.57 + 1.3));
  vec2 lilac = vec2(0.46 + 0.10 * sin(t * 0.43 + 2.0), 0.17 + 0.14 * cos(t * 0.73));
  float b = cloud(p, blue, vec2(0.28, 0.65));
  float v = cloud(p, violet, vec2(0.26, 0.63));
  float f = cloud(p, pink, vec2(0.30, 0.66));
  float c = cloud(p, coral, vec2(0.23, 0.57));
  float l = cloud(p, lilac, vec2(0.27, 0.47));
  vec3 color = (
    vec3(0.49, 0.37, 0.93) * 0.10 +
    vec3(0.25, 0.40, 1.00) * b +
    vec3(0.55, 0.30, 0.97) * v +
    vec3(1.00, 0.30, 0.72) * f +
    vec3(1.00, 0.59, 0.57) * c +
    vec3(0.73, 0.50, 1.00) * l
  ) / (0.10 + b + v + f + c + l);

  float glow = cloud(p, blue + vec2(0.01, 0.19), vec2(0.11, 0.28)) * 0.55;
  glow += cloud(p, lilac + vec2(-0.04, 0.02), vec2(0.14, 0.20)) * 0.48;
  glow += cloud(p, pink + vec2(0.06, 0.18), vec2(0.14, 0.23)) * 0.35;
  glow += cloud(p, coral + vec2(-0.02, -0.06), vec2(0.10, 0.27)) * 0.30;
  color = mix(color, vec3(0.96, 0.91, 1.00), min(glow, 0.65));
  gl_FragColor = vec4(color, 1.0);
}
`

export function AgentReasoningWave({ active }: { active: boolean }) {
  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const phase = useRef(0)
  const present = useIsPresent()

  useEffect(() => {
    const element = root.current
    const surface = canvas.current
    if (!element || !surface || !active || !present) return
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)')
    let renderer: ReturnType<typeof createFragmentRenderer>
    let frame = 0
    let previous = 0
    let visible = true
    let unavailable = false
    const tick = (now: number) => {
      if (now - previous >= 1000 / 60 - 1) {
        phase.current += Math.min((now - previous) / 1000, 0.05)
        previous = now
        renderer?.draw(phase.current)
      }
      frame = requestAnimationFrame(tick)
    }
    const sync = () => {
      cancelAnimationFrame(frame)
      surface.style.opacity = '0'
      if (document.hidden || !visible || preference.matches || unavailable) return
      if (!renderer) {
        try {
          renderer = createFragmentRenderer(surface, fragmentSource)
        } catch {
          unavailable = true
          return
        }
        unavailable = !renderer
        renderer?.resize()
      }
      if (!renderer) return
      renderer.draw(phase.current)
      surface.style.opacity = '1'
      previous = performance.now()
      frame = requestAnimationFrame(tick)
    }
    const resize = new ResizeObserver(() => {
      renderer?.resize()
      if (!document.hidden && visible && !preference.matches && !unavailable)
        renderer?.draw(phase.current)
    })
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      sync()
    })
    const contextLost = () => {
      unavailable = true
      sync()
    }
    resize.observe(surface)
    observer.observe(element)
    surface.addEventListener('webglcontextlost', contextLost)
    document.addEventListener('visibilitychange', sync)
    preference.addEventListener('change', sync)
    sync()
    return () => {
      cancelAnimationFrame(frame)
      surface.style.opacity = '0'
      resize.disconnect()
      observer.disconnect()
      surface.removeEventListener('webglcontextlost', contextLost)
      document.removeEventListener('visibilitychange', sync)
      preference.removeEventListener('change', sync)
      renderer?.dispose()
    }
  }, [active, present])

  return (
    <div
      ref={root}
      aria-hidden="true"
      data-slot="reasoning-wave"
      className="pointer-events-none relative size-full overflow-hidden bg-[linear-gradient(110deg,#546cff_0%,#9c63ee_35%,#f35cbb_68%,#ff958e_100%)]"
    >
      <canvas ref={canvas} className="absolute inset-0 size-full opacity-0" />
    </div>
  )
}
