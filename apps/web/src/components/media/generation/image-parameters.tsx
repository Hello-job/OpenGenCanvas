import { ImageSizeControls } from '@/components/media/image-size-controls'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { RatioSymbol } from '@opengencanvas/ui/components/ui/ratio-symbol'
import { cn } from '@opengencanvas/ui/lib/utils'
import {
  imageSizeOptions,
  parameterLabel,
  type GenerationSettings,
  type ModelTemplate,
  type ParameterValue,
} from '@opengencanvas/client/lib/models/parameters'
import { VideoToolParameters } from './video-parameters'

export function SidebarImageParameters({
  model,
  settings,
  disabled,
  onChange,
}: {
  model: ModelTemplate
  settings: GenerationSettings
  disabled: boolean
  onChange: (key: string, value: ParameterValue) => void
}) {
  const fields = ['ratio', 'resolution', 'quality', 'size', 'background'].flatMap((key) =>
    model.fields.filter((field) => field.key === key && field.kind === 'choices'),
  )
  const remaining = model.fields.filter((field) => !fields.includes(field))
  const label = fields
    .map((field) => parameterLabel(field, settings.parameters[field.key]))
    .join(' · ')
  return (
    <>
      {fields.length > 0 && (
        <Popover.Root>
          <Popover.Trigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              aria-label={'图片输出配置：' + label}
              className="h-8 gap-1 px-2"
            >
              {fields.some((field) => field.key === 'ratio') && (
                <RatioSymbol value={String(settings.parameters.ratio ?? '')} />
              )}
              {label}
            </Button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              aria-label="图片输出配置"
              side="top"
              align="start"
              sideOffset={8}
              className="z-50 grid max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[calc(100vw-24px)] gap-4 overflow-y-auto overscroll-contain rounded-[var(--radius-dialog)] border border-border bg-popover p-4 shadow-panel"
            >
              {fields.map((field) => {
                const sizeOptions = imageSizeOptions(field)
                if (sizeOptions)
                  return (
                    <ImageSizeControls
                      key={field.key}
                      options={sizeOptions}
                      value={settings.parameters[field.key]}
                      defaultValue={field.default}
                      disabled={disabled}
                      onChange={(size) => onChange(field.key, size)}
                    />
                  )
                return (
                  <fieldset key={field.key} disabled={disabled}>
                    <legend className="mb-2 font-medium">{field.label}</legend>
                    <div className="flex flex-wrap gap-1.5">
                      {field.kind === 'choices' &&
                        field.options.map((option) => {
                          const selected = settings.parameters[field.key] === option.value
                          return (
                            <Button
                              key={String(option.value)}
                              type="button"
                              size="sm"
                              variant="ghost"
                              aria-pressed={selected}
                              className={cn(
                                'min-h-8 gap-1 rounded-lg border border-line',
                                selected && 'border-selection bg-secondary',
                              )}
                              onClick={() => onChange(field.key, option.value)}
                            >
                              {field.key === 'ratio' && (
                                <RatioSymbol value={String(option.value)} />
                              )}
                              {parameterLabel(field, option.value)}
                            </Button>
                          )
                        })}
                    </div>
                  </fieldset>
                )
              })}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
      {remaining.length > 0 && (
        <VideoToolParameters
          label="其他图片参数"
          settings={settings}
          fields={remaining}
          disabled={disabled}
          onChange={onChange}
        />
      )}
    </>
  )
}
