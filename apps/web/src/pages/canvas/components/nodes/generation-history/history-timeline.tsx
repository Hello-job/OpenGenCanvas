import { useState } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { canvasMessages } from '@/i18n/messages/canvas'
import type { NodeHistoryGroup } from './utils/history-selection'
import { cn } from '@opengencanvas/ui/lib/utils'

const t = canvasMessages.nodeHistory

export function HistoryTimeline({
  groups,
  selectedId,
  onSelect,
}: {
  groups: NodeHistoryGroup[]
  selectedId?: string
  onSelect: (id: string) => void
}) {
  const reduceMotion = useReducedMotion()
  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const dateFormat = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
  const transition = reduceMotion
    ? { duration: 0 }
    : { type: 'spring' as const, stiffness: 380, damping: 28 }
  return (
    <nav
      aria-label={t.batches}
      className="pointer-events-none absolute top-10 right-0 max-h-48 w-44 overflow-y-auto py-2"
    >
      {groups.map((group) => {
        const label = dateFormat.format(new Date(group.version.createdAt))
        const active = selectedId === group.id
        const hovered = hoveredId === group.id
        let scaleX = 0.65
        if (active) scaleX = 1
        else if (hovered) scaleX = 0.85
        return (
          <Button
            key={group.id}
            variant="ghost"
            aria-pressed={active}
            aria-label={t.groupLabel({
              date: label,
              count: group.entries.length,
            })}
            className="pointer-events-auto relative ml-auto flex h-6 w-16 justify-end rounded-control py-0 pr-2 pl-0 hover:bg-transparent active:bg-transparent"
            onPointerEnter={() => setHoveredId(group.id)}
            onPointerLeave={() => setHoveredId(null)}
            onFocus={() => setHoveredId(group.id)}
            onBlur={() => setHoveredId(null)}
            onClick={() => onSelect(group.id)}
          >
            <motion.span
              aria-hidden
              className="pointer-events-none absolute right-full mr-2 text-right text-xs font-normal text-soft"
              initial={false}
              animate={{ opacity: hovered ? 1 : 0, x: hovered ? 0 : 6 }}
              transition={transition}
            >
              <span className="block">{label}</span>
              <span className="block text-muted-foreground">
                {t.assetCount({
                  count: group.entries.length,
                })}
              </span>
            </motion.span>
            <motion.span
              aria-hidden
              initial={false}
              animate={{
                scaleX,
              }}
              transition={transition}
              className={cn(
                'h-1 w-12 shrink-0 origin-right rounded-full',
                active ? 'bg-foreground' : 'bg-muted-foreground',
              )}
            />
          </Button>
        )
      })}
    </nav>
  )
}
