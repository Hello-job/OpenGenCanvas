import { useEffect, useState } from 'react'

export function usePropertyMenu() {
  const [open, setOpen] = useState(false)
  const [trigger, setTrigger] = useState<HTMLButtonElement | null>(null)
  const [panel, setPanel] = useState<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!open) return
    const dismiss = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Node && !panel?.contains(target) && !trigger?.contains(target))
        setOpen(false)
    }
    window.addEventListener('pointerdown', dismiss, true)
    return () => window.removeEventListener('pointerdown', dismiss, true)
  }, [open, panel, trigger])

  return {
    open,
    triggerProps: { ref: setTrigger },
    panelProps: { ref: setPanel },
    toggle: () => setOpen((value) => !value),
    close: () => setOpen(false),
  }
}
