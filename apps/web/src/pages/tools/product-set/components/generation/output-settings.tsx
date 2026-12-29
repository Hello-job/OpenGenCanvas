import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { RatioSymbol } from '@opengencanvas/ui/components/ui/ratio-symbol'
import { parameterLabel } from '@opengencanvas/client/lib/models/parameters'
import type { ImageCreationEditor } from '@/lib/image-creations'
import { ChevronDown } from 'lucide-react'

export function ProductOutputSettings({
  editor,
  disabled,
}: {
  editor: ImageCreationEditor
  disabled: boolean
}) {
  const fields = editor.model?.fields ?? []
  const ratio = fields.find((field) => field.kind === 'choices' && field.visual === 'ratio')
  const resolution = fields.find((field) => field.key === 'resolution')
  if (!ratio && !resolution) return null
  const { parameters } = editor.settings
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button type="button" variant="secondary" aria-label="画面设置" className="min-w-0 gap-1.5">
          {ratio && <RatioSymbol value={String(parameters[ratio.key] ?? '')} />}
          <span className="truncate">
            {[ratio, resolution]
              .flatMap((field) => (field ? [parameterLabel(field, parameters[field.key])] : []))
              .join(' · ')}
          </span>
          <ChevronDown className="size-3.5 shrink-0" />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          aria-label="画面设置"
          className="z-[80] w-72 max-w-[calc(100vw-1.5rem)] space-y-4 rounded-xl border border-line bg-popover p-3 text-foreground"
        >
          {[ratio, editor.configuration?.allowResolutionSelection ? resolution : undefined].map(
            (field) =>
              field?.kind === 'choices' && (
                <fieldset key={field.key}>
                  <legend className="mb-2 text-soft">
                    {field === ratio ? '画面比例' : field.label}
                  </legend>
                  <div className="flex flex-wrap gap-1">
                    {field.options.map((option) => (
                      <Button
                        type="button"
                        key={String(option.value)}
                        variant={option.value === parameters[field.key] ? 'secondary' : 'ghost'}
                        aria-pressed={option.value === parameters[field.key]}
                        disabled={disabled}
                        onClick={() =>
                          editor.patch({
                            parameters: { ...editor.raw.parameters, [field.key]: option.value },
                          })
                        }
                      >
                        {field === ratio && <RatioSymbol value={String(option.value)} />}
                        {option.label}
                      </Button>
                    ))}
                  </div>
                </fieldset>
              ),
          )}
          {resolution && !editor.configuration?.allowResolutionSelection && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-soft">{resolution.label}</span>
              <span>{parameterLabel(resolution, parameters[resolution.key])}</span>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
