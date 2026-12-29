import { Fragment, type PointerEvent } from 'react'
import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { EditorSession } from '../use-editor-session'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'

export function PenControls({
  doc,
  pen,
  getPointerFromEvent,
}: Pick<EditorSession, 'doc' | 'pen'> & {
  getPointerFromEvent: EditorSession['viewport']['getPointerFromEvent']
}) {
  const toast = useNotifications()
  const { t } = useI18n()
  const { penDraft, penDragRef, setPenDraft } = doc
  const { penMousePos, penHoverFirstAnchor } = pen
  const { snapshotPenDraft } = doc.history
  if (!penDraft) return null

  function start(event: PointerEvent<HTMLButtonElement>, index: number, handle?: 'in' | 'out') {
    if (event.button !== 0) return
    event.stopPropagation()
    penDragRef.current = { index, handle, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const drag = penDragRef.current
    if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId)) return
    const point = getPointerFromEvent(event)
    if (!drag.moved) {
      snapshotPenDraft()
      drag.moved = true
    }
    setPenDraft((previous) => {
      if (!previous) return previous
      const anchors = [...previous.anchors]
      const p = anchors[drag.index]
      if (drag.handle) anchors[drag.index] = { ...p, [drag.handle]: point }
      else {
        const dx = point.x - p.x
        const dy = point.y - p.y
        anchors[drag.index] = {
          ...point,
          in: p.in && { x: p.in.x + dx, y: p.in.y + dy },
          out: p.out && { x: p.out.x + dx, y: p.out.y + dy },
        }
      }
      return { ...previous, anchors }
    })
  }

  function end(event: PointerEvent<HTMLButtonElement>) {
    const drag = penDragRef.current
    penDragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId)
    if (
      event.type === 'pointercancel' ||
      !drag ||
      drag.moved ||
      drag.handle ||
      drag.index !== 0 ||
      !penDraft ||
      penDraft.closed ||
      penDraft.anchors.length < 3
    )
      return
    snapshotPenDraft()
    setPenDraft({ ...penDraft, closed: true })
    toast.info(t('canvas.imageEditor.editPath'))
  }

  return (
    <div className="pointer-events-none absolute inset-0">
      {penMousePos && !penDraft.closed && (
        <>
          <div
            className="absolute inset-x-0 border-t border-dashed border-media-guide"
            style={{ top: penMousePos.y }}
          />
          <div
            className="absolute inset-y-0 border-l border-dashed border-media-guide"
            style={{ left: penMousePos.x }}
          />
        </>
      )}
      {penDraft.anchors.map((anchor, index) => (
        <Fragment key={index}>
          {(['in', 'out'] as const).map((handle) => {
            const point = anchor[handle]
            if (!point) return null
            const dx = point.x - anchor.x
            const dy = point.y - anchor.y
            return (
              <Fragment key={handle}>
                <div
                  className="absolute h-px origin-left bg-selection"
                  style={{
                    left: anchor.x,
                    top: anchor.y,
                    width: Math.hypot(dx, dy),
                    transform: `rotate(${Math.atan2(dy, dx)}rad)`,
                  }}
                />
                <button
                  type="button"
                  aria-label={t('canvas.imageEditor.penHandle', {
                    index: index + 1,
                  })}
                  className="pointer-events-auto absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-rose-300 shadow"
                  style={{ left: point.x, top: point.y }}
                  data-keep-cursor="true"
                  onPointerDown={(event) => start(event, index, handle)}
                  onPointerMove={move}
                  onPointerUp={end}
                  onPointerCancel={end}
                />
              </Fragment>
            )
          })}
          <button
            type="button"
            aria-label={t('canvas.imageEditor.penAnchor', { index: index + 1 })}
            className={cn(
              'pointer-events-auto absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white shadow',
              index === 0 && penHoverFirstAnchor ? 'bg-yellow-400' : 'bg-media-guide',
            )}
            style={{ left: anchor.x, top: anchor.y }}
            data-keep-cursor="true"
            onPointerDown={(event) => start(event, index)}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
          />
        </Fragment>
      ))}
    </div>
  )
}
