import { Volume2, VolumeX } from 'lucide-react'
import { EditIconButton } from '../controls/edit-icon-button'
import { useI18n } from '../../video-editor-context'

export function EditPreviewVolume({
  volume,
  muted,
  onChange,
  onToggleMute,
}: {
  volume: number
  muted: boolean
  onChange: (volume: number) => void
  onToggleMute: () => void
}) {
  const { t } = useI18n()
  const percent = Math.round(volume * 100)
  return (
    <div
      role="group"
      aria-label={t('videoEditor.previewVolume')}
      className="group/preview-volume relative flex items-center"
    >
      <EditIconButton
        label={muted ? 'unmutePreview' : 'mutePreview'}
        icon={muted ? VolumeX : Volume2}
        active={muted}
        onClick={onToggleMute}
      />
      <div className="invisible absolute bottom-full left-1/2 z-10 -translate-x-1/2 pb-1 group-focus-within/preview-volume:visible group-hover/preview-volume:visible">
        <div className="flex min-w-9 flex-col items-center gap-1 rounded-control border border-border bg-surface-raised px-1 py-2 shadow-dropdown">
          <span aria-hidden="true" className="text-xs tabular-nums">
            {percent}
          </span>
          <input
            type="range"
            name="preview-volume"
            aria-label={t('videoEditor.previewVolume')}
            aria-valuetext={t('videoEditor.previewVolumePercent', { percent })}
            min={0}
            max={100}
            step={1}
            value={percent}
            onChange={(event) => onChange(event.currentTarget.valueAsNumber / 100)}
            className="h-20 w-6 cursor-pointer rounded-control accent-foreground [direction:rtl] [writing-mode:vertical-lr] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          />
        </div>
      </div>
    </div>
  )
}
