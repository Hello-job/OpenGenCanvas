import { AlignCenter, AlignLeft, AlignRight, Bold, Italic } from 'lucide-react'
import { EditIconButton } from '../controls/edit-icon-button'
import { TextStyleNumber } from '../text/text-style-number'
import { TextColorField } from '../text/text-color-field'
import { TextFontFields } from '../text/text-font-fields'
import type { TextClip } from '../../types'
import { useTextChanges } from '../../video-editor-context'
export function SubtitleStyleControls({
  clip,
  disabled,
  onChange,
}: {
  clip: TextClip
  disabled: boolean
  onChange: (clip: TextClip) => void
}) {
  const { mixed, change } = useTextChanges(onChange)
  const bold = !mixed('bold') && (clip.fontWeight ?? (clip.bold === false ? 400 : 600)) >= 600
  const italic = !mixed('italic') && !!clip.italic
  const fields = [
    ['fontSize', clip.fontSize, 1, 500, 'px'],
    ['letterSpacing', clip.letterSpacing ?? 0, -50, 100, 'px'],
    ['lineHeight', clip.lineHeight ?? 125, 50, 300, '%'],
  ] as const
  return (
    <>
      <TextFontFields clip={clip} disabled={disabled} onChange={onChange} />
      {fields.map(([key, value, min, max, unit]) => (
        <TextStyleNumber
          key={key}
          label={key}
          value={value}
          min={min}
          max={max}
          step={1}
          unit={unit}
          disabled={disabled}
          change={(n) => ({ ...clip, [key]: n })}
          onChange={onChange}
        />
      ))}
      <TextColorField
        clip={clip}
        field="color"
        alpha="textOpacity"
        disabled={disabled}
        onChange={onChange}
      />
      <TextColorField
        clip={clip}
        field="strokeColor"
        alpha="strokeOpacity"
        disabled={disabled}
        onChange={onChange}
      />
      <div className="flex items-center gap-2">
        <EditIconButton
          label="bold"
          icon={Bold}
          active={bold}
          disabled={disabled}
          onClick={() => change({ ...clip, fontWeight: bold ? 400 : 600 }, 'fontWeight')}
        />
        <EditIconButton
          label="italic"
          icon={Italic}
          active={italic}
          disabled={disabled}
          onClick={() => change({ ...clip, italic: !italic }, 'italic')}
        />
        {(['left', 'center', 'right'] as const).map((align, i) => (
          <EditIconButton
            key={align}
            label={'align' + align}
            icon={[AlignLeft, AlignCenter, AlignRight][i]}
            active={!mixed('align') && (clip.align ?? 'center') === align}
            disabled={disabled}
            onClick={() => change({ ...clip, align }, 'align')}
          />
        ))}
      </div>
    </>
  )
}
