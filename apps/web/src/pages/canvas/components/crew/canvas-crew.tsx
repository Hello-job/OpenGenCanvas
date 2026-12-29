import { useCallback, useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react'
import { createPaintTargets } from './targets'
import { Clapperboard, Megaphone } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { canvasMessages } from '@/i18n/messages/canvas'
import type { createStage } from './stage'

const preference = 'opengencanvas:canvas-crew-hidden'

export function useCanvasCrew(personal: boolean) {
  const [available, setAvailable] = useState(true)
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(preference) === 'true'
    } catch {
      return false
    }
  })
  const [targets] = useState(createPaintTargets)
  const anchor = useRef<HTMLDivElement>(null)
  const setAnchor = useCallback((element: HTMLDivElement | null) => {
    anchor.current = element
  }, [])
  const entry = useRef<HTMLButtonElement>(null)
  const [meeting, setMeeting] = useState<{ requestId?: string } | null>(null)
  const dismiss = useCallback(() => setMeeting(null), [])
  const enabled = personal && available
  function toggleVisibility() {
    dismiss()
    setHidden(!hidden)
    try {
      localStorage.setItem(preference, String(!hidden))
    } catch {
      // Viewing preferences are optional in private windows.
    }
  }
  return {
    visible: enabled && !hidden,
    targets,
    subscribe: targets.subscribe,
    hasWork: targets.hasWork,
    anchor,
    setAnchor,
    entry,
    meeting,
    toggleVisibility: enabled ? toggleVisibility : undefined,
    meet: () => setMeeting({}),
    shoot: (requestId: string) => setMeeting((current) => current && { requestId }),
    dismiss,
    unavailable: () => setAvailable(false),
  }
}

export function CrewLayer({
  targets,
  meeting,
  entry,
  anchor,
  unavailable,
}: ReturnType<typeof useCanvasCrew>) {
  const container = useRef<HTMLDivElement>(null)
  const wake = useRef<(() => void) | null>(null)
  const gathering = useEffectEvent(() => !!meeting)
  const onFailure = useEffectEvent(unavailable)
  useEffect(() => {
    const target = container.current
    if (!target) return
    let cancelled = false
    let loading = false
    let stage: ReturnType<typeof createStage> | undefined
    const fail = () => {
      if (!cancelled) onFailure()
    }
    // No WebGL context or frame loop for an ordinary canvas/manual generation.
    function sync() {
      if (stage) return stage.redraw()
      if (loading || (!gathering() && !targets.hasWork())) return
      loading = true
      void import('./stage')
        .then(({ createStage }) => {
          if (cancelled) return
          stage = createStage(
            target!,
            targets,
            () => ({
              entry: entry.current,
              anchor: anchor.current,
              gathering: gathering(),
            }),
            fail,
          )
        })
        .catch(fail)
    }
    wake.current = sync
    const unsubscribe = targets.subscribe(sync)
    return () => {
      cancelled = true
      unsubscribe()
      wake.current = null
      stage?.dispose()
    }
  }, [targets, entry, anchor])
  useEffect(() => {
    wake.current?.()
  }, [meeting])
  return (
    <div
      ref={container}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
    />
  )
}

export function MeetingButton({
  entry,
  meeting,
  toggleMeeting,
}: {
  entry: RefObject<HTMLButtonElement | null>
  meeting: boolean
  toggleMeeting: () => void
}) {
  const Icon = meeting ? Clapperboard : Megaphone
  return (
    <Button
      ref={entry}
      type="button"
      size="sm"
      variant={meeting ? 'primary' : 'secondary'}
      className="h-10 shrink-0 rounded-[var(--radius-navigation)] px-3 canvas-dock max-[380px]:px-2 max-[360px]:absolute max-[360px]:right-0 max-[360px]:bottom-14"
      aria-pressed={meeting}
      onClick={toggleMeeting}
      onKeyDown={(event) => {
        if (meeting && event.key === 'Escape') {
          event.stopPropagation()
          toggleMeeting()
        }
      }}
    >
      <Icon aria-hidden="true" size={14} className="max-[380px]:hidden" />
      {meeting ? canvasMessages.crew.dismiss : canvasMessages.crew.meet}
    </Button>
  )
}
