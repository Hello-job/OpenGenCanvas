import { Clock3, Settings2, Video, Volume2, VolumeX } from 'lucide-react'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@opengencanvas/ui/components/ui/beui/select'
import { ParameterControl } from '@/pages/canvas/components/parameter-control'
import { RatioSymbol } from '@opengencanvas/ui/components/ui/ratio-symbol'
import { InlineSlider } from '@/components/ui/beui/range-slider-inline'
import { cn } from '@opengencanvas/ui/lib/utils'
import {
  parameterLabel,
  type GenerationSettings,
  type ParameterField,
  type ParameterValue,
} from '@opengencanvas/client/lib/models/parameters'

const outputKeys = ['resolution', 'duration', 'ratio', 'audio']
const ratioOrder = ['1:1', '21:9', '16:9', '4:3', '3:4', '9:16']

type ParameterProps = {
  field: ParameterField
  value?: ParameterValue
  disabled: boolean
  onChange: (value: ParameterValue) => void
  compact?: boolean
}

export function VideoToolParameters({
  fields,
  label = '视频输出配置',
  settings,
  disabled,
  onChange,
}: {
  label?: string
  fields: ParameterField[]
  settings?: GenerationSettings
  disabled: boolean
  onChange: (key: string, value: ParameterValue) => void
}) {
  const output = outputKeys.flatMap((key) => fields.filter((field) => field.key === key))
  const advanced = fields.filter((field) => !outputKeys.includes(field.key))
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-2">
      {output.map((field) => (
        <VideoToolParameter
          key={field.key}
          field={field}
          value={settings?.parameters[field.key]}
          disabled={disabled}
          onChange={(value) => onChange(field.key, value)}
        />
      ))}
      {advanced.length > 0 && (
        <Popover.Root>
          <Popover.Trigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="更多配置"
              disabled={disabled}
              className="ml-auto size-8 rounded-lg bg-contrast/5 text-soft hover:bg-contrast/10"
            >
              <Settings2 className="size-3.5" />
            </Button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side="top"
              align="end"
              sideOffset={8}
              aria-label="更多配置"
              className="z-50 flex w-72 max-w-[calc(100vw-24px)] flex-col gap-4 rounded-[var(--radius-dialog)] border border-border bg-popover p-4 text-sm text-foreground shadow-panel"
            >
              {advanced.map((field) => (
                <div key={field.key} className="flex items-center justify-between gap-4">
                  <span className="text-soft">{field.label}</span>
                  <VideoToolParameter
                    field={field}
                    value={settings?.parameters[field.key]}
                    compact={false}
                    disabled={disabled}
                    onChange={(value) => onChange(field.key, value)}
                  />
                </div>
              ))}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      )}
    </div>
  )
}

function optionLabel(field: ParameterField, value: ParameterValue) {
  if (field.key === 'duration' && typeof value === 'number') return `${value}"`
  if (field.key === 'resolution' && typeof value === 'string') return value.replace(/p$/i, 'p')
  return parameterLabel(field, value)
}

function parameterOptions(field: ParameterField) {
  if (field.kind === 'choices') {
    if (field.key !== 'ratio') return field.options
    return [...field.options].sort((a, b) => {
      const left = ratioOrder.indexOf(String(a.value)),
        right = ratioOrder.indexOf(String(b.value))
      return (left < 0 ? ratioOrder.length : left) - (right < 0 ? ratioOrder.length : right)
    })
  }
  const steps = Math.floor((field.max - field.min) / field.step)
  if (!Number.isFinite(steps) || steps < 0 || steps > 120) return []
  return Array.from({ length: steps + 1 }, (_, index) => {
    const value = Number((field.min + field.step * index).toFixed(6))
    return { value, label: optionLabel(field, value) }
  })
}

function VideoToolParameter({ field, value, disabled, onChange, compact = true }: ParameterProps) {
  if (
    field.key === 'duration' &&
    (field.kind === 'range' || field.options.every((option) => typeof option.value === 'number'))
  )
    return (
      <VideoDurationParameter field={field} value={value} disabled={disabled} onChange={onChange} />
    )
  if (
    field.kind === 'choices' &&
    field.key === 'audio' &&
    field.options.some((option) => option.value === true) &&
    field.options.some((option) => option.value === false)
  )
    return (
      <Tooltip content={field.label}>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          role="switch"
          aria-label={field.label}
          aria-checked={value === true}
          pressScale={1}
          disabled={disabled}
          onClick={() => onChange(value !== true)}
          className="h-8 min-w-16 gap-1 rounded-lg bg-contrast/5 px-2 font-normal text-foreground hover:bg-contrast/10 disabled:opacity-50"
        >
          {value ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5" />}
          {value ? 'ON' : 'OFF'}
        </Button>
      </Tooltip>
    )
  const options = parameterOptions(field)
  if (!options.length)
    return (
      <Popover.Root>
        <Popover.Trigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            className="h-8 rounded-lg bg-contrast/5 px-2"
          >
            {value === undefined ? '—' : optionLabel(field, value)}
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side="top"
            align="start"
            sideOffset={8}
            className="z-50 w-72 max-w-[calc(100vw-24px)] rounded-[var(--radius-dialog)] border border-border bg-popover p-4 text-sm text-foreground shadow-panel"
          >
            <fieldset disabled={disabled} className="min-w-0 border-0 p-0 disabled:opacity-50">
              <ParameterControl
                field={field}
                value={value}
                change={onChange}
                onBegin={() => {}}
                onEnd={() => {}}
              />
            </fieldset>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    )
  const selected = options.findIndex((option) => option.value === value)
  const display = value === undefined ? '—' : optionLabel(field, value)
  const ratio = field.key === 'ratio'
  return (
    <Tooltip content={field.label}>
      <div>
        <Select
          value={selected < 0 ? '' : String(selected)}
          disabled={disabled}
          onValueChange={(index) => {
            const option = options[Number(index)]
            if (option) onChange(option.value)
          }}
        >
          <SelectTrigger
            aria-label={`${field.label}：${display}`}
            className={cn(
              'h-8 min-h-8 w-auto min-w-16 justify-center gap-1 rounded-lg! border-0 bg-contrast/5 px-2 py-0 text-foreground hover:bg-contrast/10 focus-visible:ring-1 [&>span:last-child]:hidden',
              !compact && 'min-w-20',
            )}
          >
            <span className="flex items-center gap-1">
              {compact &&
                (ratio ? (
                  <RatioSymbol value={String(value)} />
                ) : field.key === 'duration' ? (
                  <Clock3 className="size-3.5" />
                ) : (
                  <Video className="size-3.5" />
                ))}
              <span>
                {compact && field.key === 'resolution' ? display.replace(/p$/i, '') : display}
              </span>
            </span>
          </SelectTrigger>
          <SelectContent
            className={cn(
              'max-h-[min(420px,60vh)] [scrollbar-width:thin] border-border bg-popover',
              ratio ? 'min-w-36' : 'min-w-16',
            )}
          >
            {options.map((option, index) => (
              <SelectItem
                key={String(option.value)}
                value={String(index)}
                label={optionLabel(field, option.value)}
                className="h-8 justify-start gap-3 px-3 py-0 text-foreground aria-selected:bg-contrast/5 [&>svg:last-child]:hidden"
              >
                {ratio && <RatioSymbol value={String(option.value)} />}
                <span>{optionLabel(field, option.value)}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Tooltip>
  )
}

function VideoDurationParameter({ field, value, disabled, onChange }: ParameterProps) {
  const options =
    field.kind === 'choices'
      ? [...field.options].sort((left, right) => Number(left.value) - Number(right.value))
      : []
  const range = field.kind === 'range'
  const current = range
    ? typeof value === 'number'
      ? value
      : field.min
    : Math.max(
        0,
        options.findIndex((option) => option.value === value),
      )
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`${field.label}：${value === undefined ? '—' : optionLabel(field, value)}`}
          disabled={disabled}
          pressScale={1}
          className="h-8 min-w-16 gap-1 rounded-lg bg-contrast/5 px-2 font-normal text-foreground hover:bg-contrast/10"
        >
          <Clock3 className="size-3.5" />
          {value === undefined ? '—' : optionLabel(field, value)}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          aria-label={field.label}
          className="z-50 w-72 max-w-[calc(100vw-24px)] rounded-[var(--radius-dialog)] border border-border bg-popover p-3 text-sm text-foreground shadow-panel"
        >
          <InlineSlider
            label=""
            aria-label={field.label}
            value={current}
            min={range ? field.min : 0}
            max={range ? field.max : options.length - 1}
            step={range ? field.step : 1}
            disabled={disabled}
            format={(next) => `${range ? next : (options[next]?.value ?? '—')}秒`}
            onValueChange={(next) => {
              const duration = range ? next : options[next]?.value
              if (duration !== undefined) onChange(duration)
            }}
            className="bg-surface-hover text-foreground"
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
