import { RotateCcw, Zap } from 'lucide-react'
import { IconButton } from '@openmera/ui/components/ui/button'
import {
  MorphPopover,
  MorphPopoverTrigger,
  MorphPopoverContent,
} from '@/components/ui/beui/popover-morph'
import { RangeSlider } from '@/components/ui/beui/range-slider'
import { AgentReasoningWave } from '@/pages/agent/components/conversation/agent-reasoning-wave'
import { cn } from '@openmera/ui/lib/utils'
import type { AgentCatalog, AgentMediaOptions } from '@openmera/client/types/agent'

type Effort = NonNullable<AgentMediaOptions['reasoningEffort']>
const efforts: Exclude<Effort, 'provider-default'>[] = [
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]
const labels: Record<Effort, string> = {
  'provider-default': '默认',
  minimal: '极低',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  max: '最高',
}
const fillColors: Record<Effort, string> = {
  'provider-default': 'bg-muted-foreground',
  minimal: 'bg-primary/30',
  low: 'bg-primary/45',
  medium: 'bg-primary/60',
  high: 'bg-primary/75',
  xhigh: 'bg-primary/90',
  max: 'bg-primary',
}

export function AgentReasoningControl({
  model,
  value,
  onChange,
  disabled,
  open,
  onOpenChange,
}: {
  model?: AgentCatalog['models'][number]
  value?: Effort
  onChange: (value: Effort) => void
  disabled: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  if (!model) return null
  const levels: Effort[] = [
    'provider-default',
    ...efforts.filter((effort) => model.allowedReasoningEfforts?.includes(effort)),
  ]
  const current = value ?? model.reasoningEffort ?? 'provider-default'
  const index = levels.indexOf(current)
  if (levels.length === 1 && index >= 0) return null
  const label = index >= 0 ? labels[current] : '已失效'
  const maximum = index > 0 && index === levels.length - 1
  return (
    <MorphPopover open={open} onOpenChange={onOpenChange}>
      <MorphPopoverTrigger>
        <IconButton
          aria-label={`思考强度：${label}`}
          disabled={disabled}
          className={cn(
            'size-8 rounded-lg text-soft transition-colors hover:bg-contrast/5 motion-reduce:transition-none',
            maximum && 'bg-primary/8 text-primary hover:bg-primary/12',
          )}
          tooltipDisabled={open}
        >
          <Zap className="size-3.5" />
        </IconButton>
      </MorphPopoverTrigger>
      <MorphPopoverContent
        side="top"
        align="start"
        className="w-65 max-w-[calc(100vw-24px)] rounded-[var(--radius-dialog)] bg-popover p-2.5"
      >
        <div className="relative z-20 flex items-center gap-2">
          <Zap
            aria-hidden
            className={cn('size-3.5 shrink-0 text-soft', maximum && 'text-primary')}
          />
          <div className="min-w-0 flex-1 text-center text-sm">
            <span
              className={cn(
                'font-medium transition-colors motion-reduce:transition-none',
                maximum && 'text-primary',
              )}
            >
              {label}
            </span>
            <span className="block truncate text-soft">{model.name}</span>
          </div>
          <IconButton
            aria-label="重置思考强度"
            className="size-8 rounded-lg text-soft"
            disabled={disabled}
            onClick={() => onChange(model.reasoningEffort ?? 'provider-default')}
          >
            <RotateCcw className="size-3.5" />
          </IconButton>
        </div>
        <div className="relative mt-2.5" data-reasoning-level={current}>
          <RangeSlider
            variant="adaptive"
            aria-label="思考强度"
            min={0}
            max={levels.length - 1}
            step={1}
            value={Math.max(0, index)}
            formatValueText={(position) => labels[levels[position]]}
            onValueChange={(position) => onChange(levels[position])}
            disabled={disabled}
            className={cn(
              'ring-1 ring-foreground/8 transition-shadow duration-300 motion-reduce:transition-none',
              maximum && 'ring-primary/30',
            )}
            fillClassName={cn(
              'overflow-hidden transition-colors duration-300 motion-reduce:transition-none',
              index >= 0 ? fillColors[current] : 'bg-foreground/25',
            )}
            fillContent={maximum ? <AgentReasoningWave active={open && !disabled} /> : null}
            thumbClassName="bg-foreground"
          />
        </div>
      </MorphPopoverContent>
    </MorphPopover>
  )
}
