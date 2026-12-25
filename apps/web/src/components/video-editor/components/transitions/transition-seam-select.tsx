import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/video-editor/components/controls/select'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { EditIconButton } from '../controls/edit-icon-button'
import { formatTime } from '../../utils/timeline'
import { transitionSeamLabel, type TransitionSeam } from '../../utils/transition-seams'
import { useI18n } from '../../video-editor-context'

export function TransitionSeamSelect({
  seams,
  active,
  disabled,
  onSelect,
}: {
  seams: readonly TransitionSeam[]
  active: TransitionSeam
  disabled: boolean
  onSelect: (seam: TransitionSeam) => void
}) {
  const { t } = useI18n()
  const index = seams.indexOf(active)
  const previous = seams[index - 1]
  const next = seams[index + 1]
  return (
    <div className="flex min-w-0 items-center gap-1">
      <EditIconButton
        label="previousSeam"
        icon={ChevronLeft}
        disabled={disabled || !previous}
        onClick={() => onSelect(previous)}
      />
      <Select
        value={active.right.id}
        disabled={disabled}
        onValueChange={(id) => {
          const seam = seams.find((item) => item.right.id === id)
          if (seam) onSelect(seam)
        }}
      >
        <SelectTrigger
          className="min-w-0 flex-1 [&>span]:truncate"
          aria-label={t('videoEditor.seam')}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {seams.map((seam) => (
            <SelectItem key={seam.right.id} value={seam.right.id}>
              {seam.index} → {seam.index + 1} · {formatTime(seam.time)} ·{' '}
              {transitionSeamLabel(seam, t)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <EditIconButton
        label="nextSeam"
        icon={ChevronRight}
        disabled={disabled || !next}
        onClick={() => onSelect(next)}
      />
    </div>
  )
}
