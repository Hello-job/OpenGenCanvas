import { Eye, EyeOff, ListPlus, Trash2 } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Textarea } from '@/components/video-editor/components/controls/textarea'
import { EditNumberField } from '../controls/edit-number-field'
import { EditIconButton } from '../controls/edit-icon-button'
import { useI18n } from '../../video-editor-context'
import { formatTime, MIN_CLIP_DURATION } from '../../utils/timeline'
import type { SubtitleClip } from '../../types'

export function SubtitleCueRow({
  cue,
  index,
  duration,
  disabled,
  selected,
  canInsert,
  onInsert,
  onDelete,
  onSelect,
  onChange,
  onEditing,
}: {
  cue: SubtitleClip
  index: number
  duration: number
  disabled: boolean
  selected: boolean
  canInsert: boolean
  onInsert: () => void
  onDelete: () => void
  onSelect: () => void
  onChange: (cue: SubtitleClip) => void
  onEditing: (focused: boolean) => void
}) {
  const { t } = useI18n()
  return (
    <div
      className="flex flex-col gap-2 rounded-control border border-border p-2 data-[selected]:border-white"
      data-selected={selected || undefined}
    >
      <div className="flex items-center gap-1">
        <Button
          variant="ghost"
          className="h-auto min-h-8 min-w-0 flex-1 justify-start px-1 py-1 text-left text-xs whitespace-normal text-muted-foreground tabular-nums"
          disabled={disabled}
          aria-label={t('videoEditor.selectSubtitle', {
            index: index + 1,
          })}
          onClick={() => onSelect()}
        >
          {index + 1} · {formatTime(cue.start)} — {formatTime(cue.start + cue.duration)}
        </Button>
        <EditIconButton
          label="insertSubtitleAfter"
          icon={ListPlus}
          disabled={disabled || !canInsert}
          onClick={onInsert}
        />
        <EditIconButton
          label={cue.hidden ? 'showCue' : 'hideCue'}
          icon={cue.hidden ? EyeOff : Eye}
          active={cue.hidden}
          disabled={disabled}
          onClick={() => onChange({ ...cue, hidden: !cue.hidden })}
        />
        <EditIconButton
          label="deleteSubtitle"
          icon={Trash2}
          disabled={disabled}
          onClick={onDelete}
        />
      </div>
      <Textarea
        aria-label={t('videoEditor.subtitleContent', {
          index: index + 1,
        })}
        rows={2}
        maxLength={1000}
        value={cue.text}
        disabled={disabled}
        className="min-h-16 resize-none border-0 bg-field"
        onBlur={() => onEditing(false)}
        onFocus={() => {
          onEditing(true)
          if (!selected) onSelect()
        }}
        onChange={(event) => onChange({ ...cue, text: event.target.value })}
      />
      {selected && (
        <>
          <EditNumberField
            label="start"
            value={cue.start}
            min={0}
            max={Math.max(0, cue.start + cue.duration - MIN_CLIP_DURATION)}
            step={0.001}
            unit="s"
            disabled={disabled}
            onChange={(next) =>
              onChange({
                ...cue,
                start: next,
                duration: cue.start + cue.duration - next,
              })
            }
          />
          <EditNumberField
            label="subtitleEnd"
            value={cue.start + cue.duration}
            min={cue.start + MIN_CLIP_DURATION}
            max={Math.max(duration, cue.start + MIN_CLIP_DURATION)}
            step={0.001}
            unit="s"
            disabled={disabled}
            onChange={(next) =>
              onChange({
                ...cue,
                duration: next - cue.start,
              })
            }
          />
        </>
      )}
    </div>
  )
}
