import { Trash2 } from 'lucide-react'
import { TransitionTile } from './transition-tile'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { EditNumberField } from '../controls/edit-number-field'
import { MIN_CLIP_DURATION, maxTransitionDuration } from '../../utils/timeline'
import { EDIT_TRANSITIONS, type ClipTransition, type VideoEditDocument } from '../../types'
import {
  changeTransitions,
  transitionSeams,
  type TransitionSeam,
} from '../../utils/transition-seams'
import { useI18n } from '../../video-editor-context'

export function TransitionSettings({
  doc,
  seam,
  disabled,
  onCommit,
  onSeek,
}: {
  doc: VideoEditDocument
  seam: TransitionSeam
  disabled: boolean
  onCommit: (doc: VideoEditDocument) => void
  onSeek: (time: number) => void
}) {
  const { t } = useI18n()
  const transition = seam.right.transition
  const max = maxTransitionDuration(seam.left, seam.right)
  const seams = transitionSeams(doc.clips).filter((s) => !s.right.overlay)
  const update = (value?: ClipTransition, all = false) => {
    const clips = changeTransitions(doc.clips, all ? seams : [seam], value)
    onCommit({ ...doc, clips })
    onSeek(transitionSeams(clips).find((item) => item.right.id === seam.right.id)!.time)
  }

  return (
    <>
      {transition && (
        <>
          <span className="text-xs font-medium">
            {t(`videoEditor.transition_${transition.kind}`)}
          </span>
          <EditNumberField
            label="duration"
            value={transition.requestedDuration ?? transition.duration}
            min={Math.min(MIN_CLIP_DURATION, max)}
            max={max}
            step={0.01}
            unit="s"
            disabled={disabled}
            onChange={(duration) => update({ ...transition, duration })}
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              disabled={disabled}
              variant="ghost"
              className="text-muted-foreground hover:text-foreground"
              size="sm"
              onClick={() => update()}
            >
              <Trash2 aria-hidden="true" className="size-4" />
              {t('videoEditor.removeTransition')}
            </Button>
            <Button
              disabled={disabled || seams.length < 2}
              variant="outline"
              size="sm"
              onClick={() =>
                update(
                  {
                    ...transition,
                    duration: transition.requestedDuration ?? transition.duration,
                  },
                  true,
                )
              }
            >
              {t('videoEditor.applyAllTransitions')}
            </Button>
          </div>
        </>
      )}
      <div className="grid min-h-32 flex-auto grid-cols-2 content-start gap-2 overflow-y-auto p-0.5">
        {EDIT_TRANSITIONS.map((kind) => (
          <TransitionTile
            key={kind}
            kind={kind}
            active={transition?.kind === kind}
            disabled={disabled}
            onSelect={() =>
              update({
                from: seam.left.id,
                kind,
                duration: Math.min(transition?.requestedDuration ?? transition?.duration ?? 2, max),
              })
            }
          />
        ))}
      </div>
    </>
  )
}
