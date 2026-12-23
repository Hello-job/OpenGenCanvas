import { useEffect, useState, type ComponentType } from 'react'
import type { Orb25Props } from '@/components/ui/shadercn/orbs/orb-25'

/** Keep GPU initialization out of SSR and keep the launcher usable without WebGPU. */
export function AgentOrb({ size, paused = false }: { size: number; paused?: boolean }) {
  const [Orb, setOrb] = useState<ComponentType<Orb25Props> | null>(null)

  useEffect(() => {
    if (!navigator.gpu) return
    let cancelled = false
    void import('@/components/ui/shadercn/orbs/orb-25')
      .then(({ Orb25 }) => {
        if (!cancelled) setOrb(() => Orb25)
      })
      .catch(() => {
        // An unavailable GPU chunk leaves the static orb and button operable.
      })
    return () => {
      cancelled = true
    }
  }, [])

  const fallback = (
    <span className="absolute inset-[5%] rounded-full bg-[radial-gradient(circle_at_35%_28%,#dbe8f7_0%,#65788e_24%,#151c29_52%,#0d1118_68%,#a8c8f0_94%,#dbe8f7_100%)] shadow-[inset_0_0_3px_#a8c8f0]" />
  )

  return (
    <span
      aria-hidden="true"
      className="pointer-events-none relative block shrink-0"
      style={{ width: size, height: size }}
    >
      {Orb ? <Orb size={size} paused={paused} fallback={fallback} /> : fallback}
    </span>
  )
}
