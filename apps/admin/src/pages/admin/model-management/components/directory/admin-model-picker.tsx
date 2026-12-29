import { useState } from 'react'
import { ModelKindFilter } from './model-kind-filter'
import { Box } from 'lucide-react'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '@opengencanvas/ui/components/ui/beui/combobox'

type Choice = {
  id: string
  name: string
  kind: string
  upstreamModel?: string
  unavailable?: boolean
}

export function AdminModelPicker({
  choices,
  filterKinds,
  value,
  disabled,
  onSelect,
}: {
  choices: Choice[]
  filterKinds?: boolean
  value: string
  disabled: boolean
  onSelect: (id: string) => void
}) {
  const [kind, setKind] = useState<string>()
  const [open, setOpen] = useState(false)
  const selected = choices.find((item) => item.id === value)
  return (
    <Combobox
      value={value}
      disabled={disabled}
      onValueChange={onSelect}
      open={open}
      onOpenChange={setOpen}
      className="relative"
    >
      <ComboboxTrigger className="admin-model-trigger min-w-0 border-input bg-popover">
        <span className="flex items-center gap-2">
          {selected && <ModelIcon model={selected} />}
          <ComboboxInput
            aria-label="模型"
            aria-required="true"
            placeholder="搜索模型"
            onKeyDown={(event) => {
              if (event.key === 'Enter' && event.nativeEvent.isComposing) event.preventDefault()
            }}
          />
        </span>
      </ComboboxTrigger>
      <ComboboxContent className="shadow-dropdown">
        {filterKinds && (
          <div className="px-2 pt-2">
            <ModelKindFilter value={kind} onChange={setKind} />
          </div>
        )}
        {/* Keep native list scrolling inside the portal, away from the dialog's document scroll lock. */}
        <div
          onWheel={(event) => event.stopPropagation()}
          onTouchMove={(event) => event.stopPropagation()}
        >
          <ComboboxList ariaLabel="模型">
            {choices
              .filter((item) => !kind || item.kind === kind)
              .map((item) => (
                <ComboboxItem
                  key={item.id}
                  value={item.id}
                  textValue={item.name}
                  keywords={item.upstreamModel ? [item.upstreamModel] : []}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <ModelIcon model={item} />
                    <span className="truncate">{item.name}</span>
                    {item.unavailable && <span className="shrink-0 text-warning">待适配</span>}
                  </span>
                </ComboboxItem>
              ))}
            <ComboboxEmpty>
              <Box className="mx-auto size-3.5" aria-label="无匹配模型" />
            </ComboboxEmpty>
          </ComboboxList>
        </div>
      </ComboboxContent>
    </Combobox>
  )
}
