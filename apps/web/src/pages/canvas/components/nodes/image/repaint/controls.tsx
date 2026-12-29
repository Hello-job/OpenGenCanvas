import { ModelSelectItem } from '@opengencanvas/ui/components/platform/tool-model-picker'
import {
  modelChoices,
  modelIssues,
  parameterSummary,
  type GenerationSettings,
  type ModelTemplate,
} from '@opengencanvas/client/lib/models/parameters'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { Select, SelectTrigger, SelectContent } from '@opengencanvas/ui/components/ui/beui/select'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { SlidersHorizontal } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { repaintSettings } from '@/pages/canvas/editor/image/repaint/settings'

// Draft controls intentionally have no editor/store dependency: changing a tool model is local.
export function RepaintControls({
  label = '重绘',
  models,
  settings,
  onChange,
  ratio,
  disabled,
}: {
  label?: string
  models: ModelTemplate[]
  settings?: GenerationSettings
  onChange: (s: GenerationSettings) => void
  ratio: number
  disabled: boolean
}) {
  const [open, setOpen] = useState<'model' | 'params' | null>(null)
  const model = models.find((m) => m.id === settings?.modelId)
  const { options, selectedLabel } = modelChoices(models, model)
  const issues = model && settings ? modelIssues(model, settings) : []
  return (
    <>
      <Popover.Root open={open === 'params'} onOpenChange={(v) => setOpen(v ? 'params' : null)}>
        <Popover.Trigger asChild>
          <Button
            variant="ghost"
            aria-label={`${label}参数`}
            disabled={disabled || !model}
            className="h-8 gap-2 rounded-lg px-2 text-sm"
          >
            <SlidersHorizontal className="size-3.5" />
            <span>{model && settings ? parameterSummary(model, settings) : '参数'}</span>
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            aria-label={`${label}参数设置`}
            side="top"
            sideOffset={8}
            className="z-[102] max-h-80 w-72 overflow-y-auto rounded-[var(--radius-dialog)] border border-border bg-popover p-3 text-sm shadow-panel"
          >
            {issues.length > 0 && <Alert className="mb-2">模型参数已变更，请重新选择模型</Alert>}
            {model?.fields.map((field) => (
              <fieldset key={field.key} className="mb-3 last:mb-0">
                <legend className="mb-2 text-soft">{field.label}</legend>
                {field.kind === 'choices' ? (
                  <div className="flex flex-wrap gap-1">
                    {field.options.map((option) => (
                      <Button
                        key={String(option.value)}
                        variant="ghost"
                        aria-pressed={settings?.parameters[field.key] === option.value}
                        className="min-h-8 rounded-lg border border-line px-2 text-sm aria-pressed:border-contrast/60 aria-pressed:bg-contrast/10"
                        onClick={() =>
                          settings &&
                          onChange({
                            ...settings,
                            parameters: { ...settings.parameters, [field.key]: option.value },
                          })
                        }
                      >
                        {option.label}
                      </Button>
                    ))}
                  </div>
                ) : (
                  <Input
                    type="number"
                    aria-label={field.label}
                    min={field.min}
                    max={field.max}
                    step={field.step}
                    value={Number(settings?.parameters[field.key] ?? field.default)}
                    onChange={(e) =>
                      settings &&
                      onChange({
                        ...settings,
                        parameters: { ...settings.parameters, [field.key]: Number(e.target.value) },
                      })
                    }
                  />
                )}
              </fieldset>
            ))}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <Select
        value={model?.id ?? ''}
        open={open === 'model'}
        onOpenChange={(v) => setOpen(v ? 'model' : null)}
        disabled={disabled}
        onValueChange={(id) => {
          const next = models.find((m) => m.id === id)
          if (next) onChange(repaintSettings(next, settings, ratio))
        }}
      >
        <SelectTrigger
          aria-label={`${label}模型`}
          className="h-8 max-w-48 border-0 bg-transparent px-2"
        >
          <span className="flex min-w-0 items-center gap-2">
            <ModelIcon model={model ?? { kind: 'image' }} />
            <span className="truncate">{selectedLabel || '选择模型'}</span>
          </span>
        </SelectTrigger>
        <SelectContent className="max-h-80 w-64">
          {options.map((option) => (
            <ModelSelectItem key={option.item.id} option={option} />
          ))}
          {!models.length && <p className="p-3 text-soft">暂无可用图片模型</p>}
        </SelectContent>
      </Select>
    </>
  )
}
