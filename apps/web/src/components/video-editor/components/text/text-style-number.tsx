import { useContext, type ComponentProps } from 'react'
import { DropdownMenuContent } from '@/components/ui/dropdown-menu'
import { EditNumberField } from '../controls/edit-number-field'
import { useTextChanges, TextPreviewContext } from '../../video-editor-context'
import type { TextClip } from '../../types'

// 菜单在按下时就会卸载。先让输入框失焦，沿用色值和数值控件的提交逻辑。
export function TextStyleMenuContent(props: ComponentProps<typeof DropdownMenuContent>) {
  return (
    <DropdownMenuContent
      {...props}
      onInteractOutside={() => {
        const input = document.activeElement
        if (
          input instanceof HTMLInputElement &&
          input.closest('[data-slot="dropdown-menu-content"]')
        )
          input.blur()
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') e.stopPropagation()
      }}
    />
  )
}

export function TextStyleNumber({
  change,
  onChange,
  ...props
}: Omit<ComponentProps<typeof EditNumberField>, 'onChange' | 'onPreview'> & {
  change: (value: number) => TextClip
  onChange: (clip: TextClip) => void
}) {
  const preview = useContext(TextPreviewContext)
  const batch = useTextChanges(onChange)
  const field =
    ({ positionX: 'x', positionY: 'y' } as Record<string, string>)[props.label] ?? props.label
  return (
    <EditNumberField
      {...props}
      placeholder={batch.mixed(field) ? batch.placeholder : props.placeholder}
      onPreview={(n) => preview(n === undefined ? undefined : change(n), field)}
      onChange={(n) => batch.change(change(n), field)}
    />
  )
}
