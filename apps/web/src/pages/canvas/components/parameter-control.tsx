import { ImageSizeControls } from '@/components/media/image-size-controls'
import { FieldError } from '@openmera/ui/components/ui/field-error'
import { useEffect, useId, useState } from 'react'
import { Tooltip } from '@openmera/ui/components/ui/beui/tooltip'
import { Input } from '@openmera/ui/components/ui/input'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { InlineSlider } from '@/components/ui/beui/range-slider-inline'
import { RatioSymbol } from '@openmera/ui/components/ui/ratio-symbol'
import { cn } from '@openmera/ui/lib/utils'
import {
  imageSizeOptions,
  parameterLabel,
  validValue,
  type ParameterField,
  type ParameterValue,
} from '@openmera/client/lib/models/parameters'

function DurationNumber({
  field,
  value,
  change,
  onBegin,
  onEnd,
  id,
}: {
  field: ParameterField & { kind: 'range' }
  value: ParameterValue | undefined
  change: (value: ParameterValue) => void
  onBegin: () => void
  onEnd: () => void
  id: string
}) {
  const [draft, setDraft] = useState(String(value ?? ''))
  useEffect(() => setDraft(String(value ?? '')), [value])
  const invalid = draft === '' || !validValue(field, Number(draft))
  return (
    <Tooltip content={invalid ? `${field.min}–${field.max}${field.unit}` : null}>
      <Input
        id={id}
        type="number"
        aria-invalid={invalid}
        min={field.min}
        max={field.max}
        step={field.step}
        value={draft}
        onFocus={() => onBegin()}
        onBlur={() => {
          if (invalid) setDraft(String(value ?? ''))
          onEnd()
        }}
        onChange={(event) => {
          setDraft(event.target.value)
          if (event.target.value !== '' && validValue(field, Number(event.target.value)))
            change(Number(event.target.value))
        }}
      />
    </Tooltip>
  )
}
export function ParameterControl({
  field,
  value,
  change,
  onBegin,
  onEnd,
}: {
  field: ParameterField
  value: ParameterValue | undefined
  change: (value: ParameterValue) => void
  onBegin: () => void
  onEnd: () => void
}) {
  const id = useId(),
    invalid = !validValue(field, value)
  const durationOptions =
    field.kind === 'choices' && field.options.every((option) => typeof option.value === 'number')
      ? [...field.options].sort((a, b) => Number(a.value) - Number(b.value))
      : []
  if (field.key === 'duration' && (field.kind === 'range' || durationOptions.length > 0)) {
    const range = field.kind === 'range'
    const current = range
      ? typeof value === 'number'
        ? value
        : field.min
      : Math.max(
          0,
          durationOptions.findIndex((option) => option.value === value),
        )
    return (
      <div className="min-w-0">
        {invalid && <FieldError className="mb-2">{parameterLabel(field, value)} 不支持</FieldError>}
        <InlineSlider
          label={field.label}
          value={current}
          min={range ? field.min : 0}
          max={range ? field.max : durationOptions.length - 1}
          step={range ? field.step : 1}
          format={(next) =>
            range ? `${next}${field.unit}` : `${durationOptions[next]?.label ?? '—'}秒`
          }
          onValueChange={(next) => {
            const duration = range ? next : durationOptions[next]?.value
            if (duration !== undefined && validValue(field, duration)) change(duration)
          }}
          onBegin={onBegin}
          onEnd={onEnd}
          className="bg-surface-hover text-foreground"
        />
      </div>
    )
  }
  const sizeOptions = imageSizeOptions(field)
  if (sizeOptions)
    return (
      <ImageSizeControls
        options={sizeOptions}
        value={value}
        defaultValue={field.default}
        onChange={(size) => {
          onEnd()
          change(size)
        }}
      />
    )
  return (
    <fieldset className="m-0 min-w-0 border-0 p-0 [&_legend]:mb-2 [&_legend]:w-full [&_legend]:p-0 [&_legend]:text-soft">
      <legend>
        {field.label}
        {invalid && (
          <span className="float-right text-sm text-warning">
            {parameterLabel(field, value)} 不支持
          </span>
        )}
      </legend>
      {field.kind === 'choices' ? (
        <div className={cn('grid gap-2', field.visual === 'ratio' ? 'grid-cols-5' : 'grid-cols-3')}>
          {field.options.map((option) => (
            <Button
              variant="ghost"
              size="sm"
              pressScale={1}
              className={cn(
                'min-h-8 rounded-lg border border-line px-1 font-normal text-soft hover:bg-surface-hover aria-pressed:border-ring aria-pressed:bg-surface-hover aria-pressed:text-foreground',
                field.visual === 'ratio' && 'h-16 flex-col gap-1 py-3',
              )}
              key={String(option.value)}
              type="button"
              aria-pressed={value === option.value}
              onClick={() => {
                onEnd()
                change(option.value)
              }}
            >
              {field.visual === 'ratio' && <RatioSymbol value={String(option.value)} />}
              {parameterLabel(field, option.value)}
            </Button>
          ))}
        </div>
      ) : (
        <div className="flex items-center gap-2.5 [&_input:focus-visible]:outline-1 [&_input:focus-visible]:outline-offset-2 [&_input:focus-visible]:outline-ring [&_input[type=number]]:w-[59px] [&_input[type=number]]:p-1.5 [&_input[type=number]]:text-center [&_input[type=range]]:w-0 [&_input[type=range]]:flex-1 [&_input[type=range]]:border-0 [&_input[type=range]]:p-0 [&_input[type=range]]:accent-[#ccc] [&>span]:text-soft">
          <Input
            type="range"
            aria-label={field.label}
            min={field.min}
            max={field.max}
            step={field.step}
            value={typeof value === 'number' ? value : field.min}
            onFocus={() => onBegin()}
            onBlur={() => onEnd()}
            onPointerDown={() => onBegin()}
            onPointerUp={() => onEnd()}
            onPointerCancel={() => onEnd()}
            onChange={(event) => change(Number(event.target.value))}
          />
          <label htmlFor={id} className="sr-only">
            {field.label}数值
          </label>
          <DurationNumber
            id={id}
            field={field}
            value={value}
            change={change}
            onBegin={onBegin}
            onEnd={onEnd}
          />
          <span>{field.unit}</span>
        </div>
      )}
    </fieldset>
  )
}
