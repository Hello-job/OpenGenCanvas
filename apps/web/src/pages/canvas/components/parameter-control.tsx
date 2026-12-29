import { ImageSizeControls } from '@/components/media/image-size-controls'
import { FieldError } from '@opengencanvas/ui/components/ui/field-error'
import { useEffect, useId, useState } from 'react'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { RangeSlider, type RangeSliderProps } from '@/components/ui/beui/range-slider'
import { canvasMessages } from '@/i18n/messages/canvas'
import { RatioSymbol } from '@opengencanvas/ui/components/ui/ratio-symbol'
import { cn } from '@opengencanvas/ui/lib/utils'
import {
  imageSizeOptions,
  parameterLabel,
  validValue,
  type ParameterField,
  type ParameterValue,
} from '@opengencanvas/client/lib/models/parameters'

function ParameterNumber({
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
  const invalid = draft.trim() === '' || !validValue(field, Number(draft))
  return (
    <Tooltip content={invalid ? `${field.min}–${field.max}${field.unit}` : null}>
      <Input
        id={id}
        inputMode="decimal"
        role="spinbutton"
        aria-valuemin={field.min}
        aria-valuemax={field.max}
        aria-valuenow={invalid ? undefined : Number(draft)}
        className="h-8 w-16 px-1.5 text-center tabular-nums"
        aria-invalid={invalid}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
          event.preventDefault()
          const previous = typeof value === 'number' ? value : field.min
          const next = Number(
            (previous + (event.key === 'ArrowUp' ? field.step : -field.step)).toFixed(6),
          )
          if (validValue(field, next)) change(next)
        }}
        value={draft}
        onFocus={() => onBegin()}
        onBlur={() => {
          if (invalid) setDraft(String(value ?? ''))
          onEnd()
        }}
        onChange={(event) => {
          setDraft(event.target.value)
          if (event.target.value.trim() !== '' && validValue(field, Number(event.target.value)))
            change(Number(event.target.value))
        }}
      />
    </Tooltip>
  )
}

type SliderInteraction = {
  onBegin: () => void
  onEnd: () => void
  compactSlider?: boolean
}

export function ParameterSlider({
  label,
  value,
  formatValueText,
  onBegin,
  onEnd,
  compactSlider,
  error,
  ...slider
}: SliderInteraction &
  Pick<RangeSliderProps, 'min' | 'max' | 'step' | 'disabled' | 'aria-label' | 'onValueChange'> & {
    label: string
    value: number
    formatValueText: (value: number) => string
    error?: string
  }) {
  return (
    <div
      className={cn('min-w-0', compactSlider ? 'space-y-1' : 'space-y-1.5')}
      onPointerDownCapture={onBegin}
      onPointerUp={onEnd}
      onPointerCancel={onEnd}
      onFocus={onBegin}
      onBlur={onEnd}
    >
      {error && <FieldError className="mb-2">{error}</FieldError>}
      <div className="flex items-center justify-between text-soft">
        <span>{label}</span>
        <span className="text-foreground tabular-nums">{formatValueText(value)}</span>
      </div>
      <RangeSlider
        aria-label={label}
        {...slider}
        value={value}
        formatValueText={formatValueText}
        className={cn('bg-accent text-foreground', compactSlider && 'h-8')}
        thumbClassName={compactSlider ? 'h-5' : undefined}
      />
    </div>
  )
}

export function ParameterControl({
  field,
  value,
  change,
  onBegin,
  onEnd,
  compactSlider,
}: SliderInteraction & {
  field: ParameterField
  value: ParameterValue | undefined
  change: (value: ParameterValue) => void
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
    const format = (next: number) =>
      range ? `${next}${field.unit}` : `${durationOptions[next]?.value ?? '—'}秒`
    return (
      <ParameterSlider
        label={field.label}
        value={current}
        min={range ? field.min : 0}
        max={range ? field.max : durationOptions.length - 1}
        step={range ? field.step : 1}
        formatValueText={format}
        compactSlider={compactSlider}
        onBegin={onBegin}
        onEnd={onEnd}
        error={invalid ? `${parameterLabel(field, value)} 不支持` : undefined}
        onValueChange={(next) => {
          const duration = range ? next : durationOptions[next]?.value
          if (duration !== undefined && validValue(field, duration)) change(duration)
        }}
      />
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
        <div
          className={cn(
            'grid gap-2',
            field.visual === 'ratio'
              ? 'grid-cols-5'
              : field.options.length === 2
                ? 'grid-cols-2'
                : field.options.length === 4
                  ? 'grid-cols-4'
                  : 'grid-cols-3',
          )}
        >
          {field.options.map((option) => (
            <Button
              variant="ghost"
              size="sm"
              pressScale={1}
              className={cn(
                'min-h-8 rounded-lg border border-line px-1 font-normal text-soft hover:bg-surface-hover aria-pressed:border-selection aria-pressed:bg-accent aria-pressed:text-foreground',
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
              {option.value === 'adaptive'
                ? canvasMessages.promptControls.adaptive
                : parameterLabel(field, option.value)}
            </Button>
          ))}
        </div>
      ) : (
        <div className="flex items-center gap-2.5">
          <div
            className="min-w-0 flex-1"
            onPointerDownCapture={() => onBegin()}
            onPointerUp={() => onEnd()}
            onPointerCancel={() => onEnd()}
            onFocus={() => onBegin()}
            onBlur={() => onEnd()}
          >
            <RangeSlider
              aria-label={field.label}
              min={field.min}
              max={field.max}
              step={field.step}
              value={typeof value === 'number' ? value : field.min}
              formatValueText={(number) => number + field.unit}
              onValueChange={(next) => {
                if (validValue(field, next)) change(next)
              }}
            />
          </div>
          <label htmlFor={id} className="sr-only">
            {field.label}数值
          </label>
          <ParameterNumber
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
