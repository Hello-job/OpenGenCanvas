import {
  modelChoices,
  type ModelOption,
  type ModelTemplate,
} from '@openmera/client/lib/models/parameters'
import { ModelIcon } from '@openmera/ui/components/icons/model-icon'
import { SelectItem } from '@openmera/ui/components/ui/beui/select'
import {
  Combobox,
  ComboboxTrigger,
  ComboboxInput,
  ComboboxContent,
  ComboboxList,
  ComboboxItem,
  ComboboxEmpty,
} from '@openmera/ui/components/ui/beui/combobox'
import { cn } from '@openmera/ui/lib/utils'

export function ToolModelPicker({
  kind = 'image',
  models,
  model,
  disabled,
  onSelect,
  contentClassName,
  compact = false,
}: {
  kind?: 'image' | 'video' | 'audio'
  models: ModelTemplate[]
  model?: ModelTemplate
  disabled: boolean
  onSelect: (model: ModelTemplate) => void
  compact?: boolean
  contentClassName?: string
}) {
  const { options, selectedLabel } = modelChoices(models, model)
  return (
    <Combobox
      value={model?.id}
      disabled={disabled}
      onValueChange={(id) => {
        const next = models.find((item) => item.id === id)
        if (next) onSelect(next)
      }}
    >
      <ComboboxTrigger
        className={cn(
          'group/model h-10 min-w-0 rounded-[var(--radius-control)] border-input bg-field px-2 focus-within:ring-0',
          compact && 'h-8 border-transparent bg-transparent hover:bg-accent',
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <ModelIcon model={model} className="group-data-[state=open]/model:hidden" />
          <ComboboxInput
            aria-label="选择模型"
            title={selectedLabel || undefined}
            placeholder={models.length ? '选择模型' : '暂无可用模型'}
            wrapperClassName="group-data-[state=closed]/model:[&>svg]:hidden"
            className="h-full truncate text-sm"
          />
        </span>
      </ComboboxTrigger>
      <ComboboxContent
        className={cn(
          'z-50 w-[min(320px,calc(100vw-24px))] rounded-[var(--radius-dialog)] border border-border bg-popover text-sm',
          contentClassName,
        )}
      >
        <ComboboxList
          ariaLabel={{ image: '图片模型', video: '视频模型', audio: '音频模型' }[kind]}
          className="max-h-80"
        >
          {options.map((option) => (
            <ComboboxItem
              key={option.item.id}
              value={option.item.id}
              textValue={option.label}
              className="text-soft data-active:text-foreground data-selected:text-foreground"
            >
              <ModelOptionContent option={option} />
            </ComboboxItem>
          ))}
          <ComboboxEmpty>没有匹配的模型</ComboboxEmpty>
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

export function ModelOptionContent({ option }: { option: ModelOption }) {
  const { item, number } = option
  return (
    <span className="flex min-w-0 items-center gap-3" title={item.description}>
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-foreground">
        <ModelIcon model={item} className="size-4" />
      </span>
      <span className="min-w-0 text-sm font-medium wrap-anywhere whitespace-normal">
        {item.name}
      </span>
      {number && (
        <span className="-ml-1 shrink-0 rounded-md bg-accent px-1.5 text-xs leading-5 text-soft tabular-nums">
          {number}
        </span>
      )}
    </span>
  )
}

export function ModelSelectItem({ option }: { option: ModelOption }) {
  return (
    <SelectItem
      value={option.item.id}
      label={option.label}
      className="min-h-12 py-2 pr-9 text-soft aria-selected:text-foreground [&>svg]:absolute [&>svg]:right-3"
    >
      <ModelOptionContent option={option} />
    </SelectItem>
  )
}
