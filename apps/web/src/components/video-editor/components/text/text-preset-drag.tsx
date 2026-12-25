import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Type } from 'lucide-react'
import { useI18n } from '../../video-editor-context'

export function TextPresetDrag({
  id,
  start,
  zoom,
}: {
  id: string
  start: { x: number; y: number; width: number }
  zoom: number
}) {
  const { t } = useI18n()
  const [point, setPoint] = useState({ ...start, inside: false })
  useEffect(() => {
    const move = (e: DragEvent) =>
      setPoint({
        ...start,
        x: e.clientX,
        y: e.clientY,
        inside: e.target instanceof Element && Boolean(e.target.closest('[data-edit-timeline]')),
      })
    window.addEventListener('dragover', move, true)
    return () => window.removeEventListener('dragover', move, true)
  }, [start])
  const name = t('videoEditor.preset_' + id)
  return createPortal(
    <div
      aria-hidden="true"
      className="pointer-events-none fixed z-[1610] -translate-y-1/2 text-[0.8125rem] text-foreground"
      style={{
        left: point.x,
        top: point.y,
        width: point.inside ? Math.max(5, 3 * zoom) : start.width,
      }}
    >
      {point.inside ? (
        <div className="flex h-8 items-center gap-2 overflow-hidden rounded-md border border-foreground bg-field px-2">
          <Type className="size-4" />
          {t('videoEditor.defaultText')}
        </div>
      ) : (
        <div className="-translate-x-1/2 rounded-xl border border-border bg-surface p-1 text-center">
          <div className="grid aspect-[121/90] place-items-center rounded-lg bg-field">{name}</div>
          {name}
        </div>
      )}
    </div>,
    document.body,
  )
}
