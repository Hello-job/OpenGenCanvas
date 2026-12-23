import { useEffect, useId, useRef } from 'react'

// Adapted from affectUI Integration Beam (MIT).
// Copyright (c) 2026 Florian Höller (adfects).
// License: docs/licenses/affectui-MIT.txt. See docs/ui-components.md.
const travel = 4500
const phases = [0, 1 / 3, 2 / 3]

export function ConnectionBeam({ path, screenScale = 1 }: { path: string; screenScale?: number }) {
  const id = `connection-beam-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`
  const coreRef = useRef<SVGPathElement>(null)
  const beamRef = useRef<SVGGElement>(null)
  const filterRef = useRef<SVGFilterElement>(null)
  const geometry = useRef({ length: 0, segment: 0 })

  useEffect(() => {
    const core = coreRef.current
    const beam = beamRef.current
    const filter = filterRef.current
    if (!core || !beam || !filter) return
    const length = core.getTotalLength()
    geometry.current = { length, segment: Math.min(84 * screenScale, length * 0.18) }
    if (!length) return
    const { segment } = geometry.current
    const bounds = core.getBBox()
    const padding = 12 * screenScale
    // A horizontal or vertical edge has an empty bounding box in one dimension.
    filter.setAttribute('x', `${bounds.x - padding}`)
    filter.setAttribute('y', `${bounds.y - padding}`)
    filter.setAttribute('width', `${bounds.width + padding * 2}`)
    filter.setAttribute('height', `${bounds.height + padding * 2}`)
    for (const line of beam.querySelectorAll<SVGPathElement>('[data-connection-pulse] path'))
      line.style.strokeDasharray = `${segment} ${length + segment}`
  }, [path, screenScale])

  useEffect(() => {
    const core = coreRef.current
    const beam = beamRef.current
    if (!core || !beam) return
    const gradients = beam.querySelectorAll('linearGradient')
    const pulses = [...beam.querySelectorAll<SVGGElement>('[data-connection-pulse]')].map(
      (pulse, index) => ({
        pulse,
        paths: pulse.querySelectorAll('path'),
        gradient: gradients[index],
      }),
    )
    let frame = 0
    let visible = true
    let started: number | null = null
    const paint = (now: number) => {
      started ??= now
      const { length, segment } = geometry.current
      for (const [index, { pulse, paths, gradient }] of pulses.entries()) {
        if (!length) {
          pulse.style.opacity = '0'
          continue
        }
        const phase = ((now - started) / travel + phases[index]) % 1
        const head = phase * (length + segment)
        const tailPoint = core.getPointAtLength(Math.max(0, head - segment))
        const headPoint = core.getPointAtLength(Math.min(length, head))
        for (const line of paths) line.style.strokeDashoffset = `${segment - head}`
        gradient.setAttribute('x1', `${tailPoint.x}`)
        gradient.setAttribute('y1', `${tailPoint.y}`)
        const coincident = tailPoint.x === headPoint.x && tailPoint.y === headPoint.y
        gradient.setAttribute('x2', `${headPoint.x + (coincident ? 0.01 : 0)}`)
        gradient.setAttribute('y2', `${headPoint.y}`)
        pulse.style.opacity = '1'
      }
      frame = requestAnimationFrame(paint)
    }
    const sync = () => {
      cancelAnimationFrame(frame)
      if (visible && !document.hidden) frame = requestAnimationFrame(paint)
      else {
        for (const { pulse } of pulses) pulse.style.opacity = '0'
        started = null
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      sync()
    })
    observer.observe(core)
    document.addEventListener('visibilitychange', sync)
    sync()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      document.removeEventListener('visibilitychange', sync)
    }
  }, [])

  return (
    <g ref={beamRef} data-flowing-highlight>
      <defs>
        {phases.map((phase, index) => (
          <linearGradient key={phase} id={`${id}-gradient-${index}`} gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="var(--color-muted-foreground)" stopOpacity={0} />
            <stop offset="0.6" stopColor="var(--color-muted-foreground)" stopOpacity={0.9} />
            <stop offset="1" stopColor="var(--color-foreground)" />
          </linearGradient>
        ))}
        <filter id={`${id}-glow`} ref={filterRef} filterUnits="userSpaceOnUse">
          <feGaussianBlur stdDeviation={3 * screenScale} />
        </filter>
      </defs>
      {phases.map((phase, index) => (
        <g key={phase} data-connection-pulse opacity={0} fill="none" strokeLinecap="round">
          <path
            d={path}
            stroke={`url(#${id}-gradient-${index})`}
            strokeWidth={6 * screenScale}
            opacity={0.45}
            filter={`url(#${id}-glow)`}
          />
          <path
            ref={index === 0 ? coreRef : undefined}
            d={path}
            stroke={`url(#${id}-gradient-${index})`}
            strokeWidth={2 * screenScale}
          />
        </g>
      ))}
    </g>
  )
}
