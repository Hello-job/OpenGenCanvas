import { createContext, useContext, useEffect, useRef } from 'react'
import { useBlocker } from '@tanstack/react-router'

type Guard = () => boolean | Promise<boolean>
export const PanelNavigationGuardContext = createContext<Set<Guard> | null>(null)

// Local panel transitions must honor the same guards as route navigation.
export function usePanelNavigationGuard(
  canLeave: Guard,
  preventUnload: boolean | (() => boolean) = false,
  guardNavigation = true,
) {
  const guards = useContext(PanelNavigationGuardContext)
  const latest = useRef(canLeave)
  useEffect(() => {
    latest.current = canLeave
  })
  useEffect(() => {
    const guard = () => latest.current()
    guards?.add(guard)
    return () => {
      guards?.delete(guard)
    }
  }, [guards])
  useBlocker({
    shouldBlockFn: async () => guardNavigation && !(await latest.current()),
    enableBeforeUnload: guardNavigation && preventUnload,
  })
}
