import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { useI18n } from '../../video-editor-context'
import { MIN_CLIP_DURATION } from '../../utils/timeline'
import { EditNumberField } from '../controls/edit-number-field'
import { EditIconButton } from '../controls/edit-icon-button'
import { TextStyleControls } from '../text/text-style-controls'
import { MediaClipProperties } from './media-clip-properties'
import type { EditClip, MediaClip } from '../../types'

export function ClipProperties({
  clip,
  mediaSelection,
  timelineDuration,
  projectWidth,
  projectHeight,
  colorControls,
  disabled,
  onChange,
  onApplyTextStyle,
  onClose,
}: {
  clip?: EditClip
  mediaSelection?: MediaClip[]
  timelineDuration: number
  projectWidth: number
  projectHeight: number
  colorControls: ReactNode
  disabled: boolean
  onChange: (clip: EditClip) => void
  onApplyTextStyle?: () => void
  onClose?: () => void
}) {
  const { t } = useI18n()
  if (!clip)
    return (
      <div className="grid h-full place-items-center text-placeholder">
        {t('videoEditor.selectClip')}
      </div>
    )
  const title = clip.kind === 'text' ? t('videoEditor.text') : clip.source.label
  return (
    <div
      data-video-editor-controls
      className="edit-clip-properties flex h-full min-h-0 flex-col bg-surface antialiased"
    >
      {onClose && (
        <header className="flex h-[42px] shrink-0 items-center justify-between gap-2 px-4 pt-2.5 pb-2 text-[0.8125rem]">
          <h2
            title={clip.kind === 'text' ? undefined : clip.source.label}
            className="min-w-0 truncate font-normal"
          >
            {mediaSelection
              ? t('videoEditor.selectedMediaCount', {
                  count: mediaSelection.length,
                })
              : title}
          </h2>
          {clip.kind === 'text' && (
            <EditIconButton label="closeProperties" icon={X} onClick={onClose} />
          )}
        </header>
      )}
      <div className="min-h-0 flex-1 overflow-auto p-3 has-[.edit-media-tabs]:p-0 has-[.edit-text-style]:p-0">
        {clip.kind === 'text' ? (
          <TextStyleControls
            key={clip.id}
            projectWidth={projectWidth}
            projectHeight={projectHeight}
            clip={clip}
            disabled={disabled}
            onChange={onChange}
            onApplyAll={onApplyTextStyle}
          >
            <div className="flex flex-col gap-2 border-t border-border pt-3">
              <EditNumberField
                label="start"
                value={clip.start}
                min={0}
                max={36000}
                sliderMax={Math.max(10, timelineDuration)}
                unit="s"
                disabled={disabled}
                onChange={(start) => onChange({ ...clip, start })}
              />
              <EditNumberField
                label="duration"
                value={clip.duration}
                min={MIN_CLIP_DURATION}
                max={36000}
                sliderMax={Math.max(10, timelineDuration)}
                unit="s"
                disabled={disabled}
                onChange={(duration) => onChange({ ...clip, duration })}
              />
            </div>
          </TextStyleControls>
        ) : (
          <MediaClipProperties
            selection={mediaSelection}
            key={clip.id}
            clip={clip}
            colorControls={colorControls}
            timelineDuration={timelineDuration}
            projectWidth={projectWidth}
            projectHeight={projectHeight}
            disabled={disabled}
            onChange={onChange}
          />
        )}
      </div>
    </div>
  )
}
