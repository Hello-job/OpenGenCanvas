import { useEffect, useState } from 'react'
import { GradientFloor } from '@/components/ui/gradient-floor'

export function AgentEntranceGlow({ userId }: { userId: string }) {
  const [play, setPlay] = useState(false)

  useEffect(() => {
    const key = `opengencanvas:agent-entrance-seen:${userId}`
    try {
      if (localStorage.getItem(key) !== null) return
      localStorage.setItem(key, 'true')
      setPlay(true)
    } catch {
      // Skip the decoration if we can't remember that it played.
    }
  }, [userId])

  return play ? <GradientFloor /> : null
}
