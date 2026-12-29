import { useState, useRef } from 'react'
import { Blend } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/components/video-editor/components/controls/dialog'
import { useI18n } from '../../video-editor-context'
import { TransitionSeamSelect } from './transition-seam-select'
import {
  transitionSeamLabel,
  transitionSeams,
  type TransitionSeam,
} from '../../utils/transition-seams'
import { TransitionSettings } from './transition-settings'
import type { VideoEditDocument } from '../../types'

export function TransitionControl({
  doc,
  zoom,
  visibleRange,
  disabled,
  onSeek,
  onCommit,
}: {
  doc: VideoEditDocument
  zoom: number
  visibleRange: { start: number; end: number }
  disabled: boolean
  onSeek: (time: number) => void
  onCommit: (doc: VideoEditDocument) => void
}) {
  const { t } = useI18n()
  const [selection, setSelection] = useState<{
    ids: string[]
    active: string
  } | null>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const seams = transitionSeams(doc.clips).filter((s) => !s.right.overlay)
  const groups: { x: number; items: TransitionSeam[] }[] = []
  for (const seam of seams) {
    const { time } = seam
    if (time < visibleRange.start || time > visibleRange.end) continue
    const x = Math.max(12, time * zoom),
      last = groups.at(-1)
    // 保证相邻按钮之间至少有 4px 间距，缩小时共用接缝选择器。
    if (last && x - last.x < 28) last.items.push(seam)
    else groups.push({ x, items: [seam] })
  }
  const active = seams.find((seam) => seam.right.id === selection?.active)
  return (
    <>
      {groups.map(({ x, items }) => {
        const first = items[0]
        const label =
          items.length === 1
            ? transitionSeamLabel(first, t)
            : t('videoEditor.seamCount', { count: items.length })
        return (
          <Button
            key={first.right.id}
            variant="outline"
            disabled={disabled}
            aria-label={label}
            title={label}
            aria-haspopup="dialog"
            className="absolute bottom-0 z-[1] size-6 -translate-x-1/2 rounded-control bg-surface-raised p-0 tabular-nums"
            style={{ left: x }}
            onClick={(e) => {
              opener.current = e.currentTarget
              setSelection({
                ids: items.map((item) => item.right.id),
                active: first.right.id,
              })
              onSeek(first.time)
            }}
          >
            {items.length === 1 ? <Blend className="size-4" /> : items.length}
            {items.some((item) => item.right.transition) && (
              <span className="absolute top-0.5 right-0.5 size-1 rounded-full bg-primary" />
            )}
          </Button>
        )
      })}
      <Dialog
        open={Boolean(active)}
        onOpenChange={(open) => {
          if (!open) setSelection(null)
        }}
      >
        {active && selection && (
          <DialogContent
            className="video-editor top-14 right-4 left-auto flex max-h-[calc(100dvh-5rem)] w-80 max-w-[calc(100vw-2rem)] translate-x-0 translate-y-0 flex-col gap-4 overflow-y-auto p-6"
            showOverlay={false}
            onCloseAutoFocus={(e) => {
              e.preventDefault()
              opener.current?.focus({ preventScroll: true })
            }}
            closeLabel={t('videoEditor.closeSettings')}
            aria-describedby={undefined}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <DialogTitle className="pr-8 font-semibold">{t('videoEditor.transition')}</DialogTitle>
            {selection.ids.length > 1 && (
              <TransitionSeamSelect
                active={active}
                seams={seams.filter((seam) => selection.ids.includes(seam.right.id))}
                disabled={disabled}
                onSelect={(seam) => {
                  setSelection({ ...selection, active: seam.right.id })
                  onSeek(seam.time)
                }}
              />
            )}
            <TransitionSettings
              key={active.right.id}
              seam={active}
              disabled={disabled}
              doc={doc}
              onCommit={onCommit}
              onSeek={onSeek}
            />
          </DialogContent>
        )}
      </Dialog>
    </>
  )
}
