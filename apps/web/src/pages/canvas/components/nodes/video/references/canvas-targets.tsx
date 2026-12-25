import { useStore, ViewportPortal } from '@xyflow/react'
import { useShallow } from 'zustand/react/shallow'
import { Check, Plus } from 'lucide-react'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { cn } from '@openmera/ui/lib/utils'
import type { ReferenceChoice } from '@/components/prompt/reference-picker'
import { videoReferences as t } from '@/i18n/messages/video-references'

// The portal shares the picker's React tree. Picks leave the active video
// selected, and the overlays disappear with the menu without mutating nodes.
export function CanvasReferenceTargets({
  items,
  expanded,
  toggle,
  close,
}: {
  items: ReferenceChoice[]
  expanded: boolean
  toggle: (id: string) => void
  close: () => void
}) {
  const nodes = useStore(useShallow((s) => items.map((item) => s.nodeLookup.get(item.id))))
  return (
    <>
      {!expanded && (
        <ViewportPortal>
          {items.map(({ id, label, referenced, issue }, i) => {
            const node = nodes[i]
            if (!node || node.hidden) return null
            const { x, y } = node.internals.positionAbsolute
            const name = referenced ? t.unpick(label) : t.pick(label)
            return (
              <button
                type="button"
                key={id}
                aria-label={name}
                aria-pressed={referenced}
                data-canvas-controls
                tabIndex={-1}
                title={issue ?? name}
                aria-disabled={!!issue}
                className={cn(
                  'nodrag nopan pointer-events-auto absolute z-[4] flex cursor-pointer items-start justify-end rounded-content border-2 border-dashed border-white/65 p-2 hover:border-solid hover:border-white hover:bg-white/10',
                  referenced && 'border-solid border-white bg-white/10',
                  issue &&
                    'cursor-not-allowed border-contrast/20 bg-black/30 hover:border-contrast/20 hover:bg-black/30',
                )}
                style={{
                  left: x,
                  top: y,
                  width: node.measured.width ?? node.width,
                  height: node.measured.height ?? node.height,
                }}
                onPointerDown={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  if (!issue) toggle(id)
                }}
                onDoubleClick={(e) => e.stopPropagation()}
              >
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-control bg-black/75 px-2 py-1 text-sm text-white',
                    referenced && 'bg-white text-black',
                  )}
                >
                  {issue ?? (
                    <>
                      {referenced ? <Check size={16} /> : <Plus size={16} />}
                      {label}
                    </>
                  )}
                </span>
              </button>
            )
          })}
        </ViewportPortal>
      )}
      <div className="flex shrink-0 items-center gap-2 border-t border-line px-2 py-2 text-xs text-soft">
        <span>{expanded ? t.pickListHint : t.pickHint}</span>
        <Button className="h-7 shrink-0 px-2 text-xs" variant="secondary" size="sm" onClick={close}>
          {t.done}
        </Button>
      </div>
    </>
  )
}
