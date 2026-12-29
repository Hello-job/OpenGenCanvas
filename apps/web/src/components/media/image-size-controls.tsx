import { useId } from 'react'
import { RadioGroup, RadioGroupItem } from '@/components/ui/beui/radio'
import { RatioSymbol } from '@opengencanvas/ui/components/ui/ratio-symbol'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { ImageSizeOption, ParameterValue } from '@opengencanvas/client/lib/models/parameters'

const optionClassName =
  'min-h-8 w-auto items-center gap-1 rounded-lg border border-line px-2 py-1 text-center whitespace-nowrap data-[state=checked]:border-selection [&>svg:last-child]:hidden'

export function ImageSizeControls({
  options,
  value,
  defaultValue,
  disabled,
  onChange,
}: {
  options: ImageSizeOption[]
  value?: ParameterValue
  defaultValue: ParameterValue
  disabled?: boolean
  onChange: (size: string) => void
}) {
  const id = useId()
  const active = options.find((option) => option.value === value)
  const defaultSize = options.find((option) => option.value === defaultValue) ?? options[0]
  const resolution = active?.resolution ?? defaultSize?.resolution
  const available = options.filter((option) => option.resolution === resolution)
  const resolutions = [...new Set(options.map((option) => option.resolution))]
  const ratios = [...new Set(options.map((option) => option.ratio))]

  return (
    <>
      <fieldset className="min-w-0 border-0 p-0">
        <legend id={id + '-resolution'} className="mb-2 font-medium">
          分辨率
        </legend>
        <RadioGroup
          orientation="horizontal"
          aria-labelledby={id + '-resolution'}
          className="gap-1.5"
          value={active?.resolution ?? ''}
          onValueChange={(next) => {
            const matches = options.filter((option) => option.resolution === next)
            const size = matches.find((option) => option.ratio === active?.ratio) ?? matches[0]
            if (size) onChange(size.value)
          }}
        >
          {resolutions.map((resolution) => (
            <RadioGroupItem
              key={resolution}
              value={resolution}
              label={resolution}
              variant="card"
              disabled={disabled}
              className={cn(optionClassName, 'min-w-12 justify-center')}
            />
          ))}
        </RadioGroup>
      </fieldset>
      <fieldset className="min-w-0 border-0 p-0">
        <legend id={id + '-ratio'} className="mb-2 font-medium">
          比例
        </legend>
        <RadioGroup
          orientation="horizontal"
          aria-labelledby={id + '-ratio'}
          className="gap-1.5"
          value={active?.ratio ?? ''}
          onValueChange={(next) => {
            const size = available.find((option) => option.ratio === next)
            if (size) onChange(size.value)
          }}
        >
          {ratios.map((ratio) => (
            <RadioGroupItem
              key={ratio}
              value={ratio}
              label={ratio}
              icon={ratio === '自动' ? undefined : <RatioSymbol value={ratio} />}
              variant="card"
              disabled={disabled || !available.some((option) => option.ratio === ratio)}
              className={optionClassName}
            />
          ))}
        </RadioGroup>
      </fieldset>
    </>
  )
}
