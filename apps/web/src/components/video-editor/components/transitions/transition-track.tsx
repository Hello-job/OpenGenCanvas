import { maxTransitionDuration, trackId } from '../../utils/timeline'
import { TransitionIcon } from '../workspace/edit-workspace'
import { TransitionRange } from './transition-range'
import type { TransitionEditing } from '../../hooks/use-transition-editing'

export function TransitionTrack({
  editing,
  rowId,
  target,
  zoom,
  visibleRange,
  onReplace,
}: {
  editing: TransitionEditing
  rowId: string
  target?: string
  zoom: number
  visibleRange: { start: number; end: number }
  onReplace: () => void
}) {
  const cuts = editing.visible.filter((s) => trackId(s.right) === rowId)
  const drop = cuts.find((s) => s.right.id === target)
  return (
    <div inert={editing.playbackEnd !== undefined} className="pointer-events-none absolute inset-0">
      {cuts.map((seam) => {
        const tr = seam.right.transition
        if (
          !tr ||
          seam.time + tr.duration / 2 < visibleRange.start ||
          seam.time - tr.duration / 2 > visibleRange.end
        )
          return null
        return (
          <TransitionRange
            key={seam.right.id}
            seam={seam}
            editing={editing}
            zoom={zoom}
            onReplace={onReplace}
          />
        )
      })}
      {drop && (
        <div
          data-transition-drop={drop.right.id}
          className="absolute inset-y-0 z-[6] grid -translate-x-1/2 place-items-center rounded-[4px] border border-white bg-black/50 text-white"
          style={{
            left: drop.time * zoom,
            width: Math.max(
              2,
              zoom *
                (drop.right.transition?.duration ??
                  Math.min(2, maxTransitionDuration(drop.left, drop.right))),
            ),
          }}
        >
          <TransitionIcon className="size-4" />
        </div>
      )}
    </div>
  )
}
