import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/video-editor/components/controls/select'
import { TextStyleNumber } from './text-style-number'
import { TEXT_ANIMATIONS, type TextClip } from '../../types'
import { useTextChanges, useI18n } from '../../video-editor-context'

export function TextAnimationControls({
  clip,
  disabled,
  onChange,
}: {
  clip: TextClip
  disabled: boolean
  onChange: (clip: TextClip) => void
}) {
  const { t } = useI18n()
  const { change, mixed, placeholder } = useTextChanges(onChange)
  return (
    <div className="flex flex-col gap-3 pt-2">
      {(['enter', 'exit', 'loop'] as const).map((group) => {
        const effect = clip.animation?.[group]
        const label = t(`videoEditor.motion_${group}`)
        return (
          <div key={group} className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <span>{label}</span>
              <Select
                disabled={disabled}
                value={mixed(group) ? '' : (effect?.kind ?? 'none')}
                onValueChange={(value) => {
                  const kind = TEXT_ANIMATIONS[group].find((item) => item === value)
                  const animation = { ...clip.animation }
                  if (!kind) delete animation[group]
                  else {
                    const duration =
                      effect?.duration ?? (group === 'loop' ? 1 : Math.min(0.3, clip.duration))
                    Object.assign(animation, { [group]: { kind, duration } })
                  }
                  change(
                    {
                      ...clip,
                      animation: Object.keys(animation).length ? animation : undefined,
                    },
                    group,
                  )
                }}
              >
                <SelectTrigger className="h-8 w-36" aria-label={label}>
                  <SelectValue placeholder={placeholder} />
                </SelectTrigger>
                <SelectContent>
                  {['none', ...TEXT_ANIMATIONS[group]].map((kind) => (
                    <SelectItem key={kind} value={kind}>
                      {t(`videoEditor.animation_${kind}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {effect && !mixed(group) && (
              <TextStyleNumber
                label={`motion_${group}Duration`}
                value={effect.duration}
                min={0.1}
                max={group === 'loop' ? 10 : clip.duration}
                step={0.1}
                unit="s"
                disabled={disabled}
                change={(duration) => ({
                  ...clip,
                  animation: {
                    ...clip.animation,
                    [group]: { ...effect, duration },
                  },
                })}
                onChange={onChange}
              />
            )}
          </div>
        )
      })}
    </div>
  )
}
