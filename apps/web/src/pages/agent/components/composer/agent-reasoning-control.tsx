import { agentMessages } from '@/i18n/messages/agent'
import { reasoningSettings } from '@/pages/agent/utils/reasoning'
import { RotateCcw, Zap } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import {
  MorphPopover,
  MorphPopoverTrigger,
  MorphPopoverContent,
} from '@/components/ui/beui/popover-morph'
import { RangeSlider } from '@/components/ui/beui/range-slider'
import { AgentReasoningWave } from '@/pages/agent/components/conversation/agent-reasoning-wave'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { AgentCatalog, AgentMediaOptions } from '@opengencanvas/client/types/agent'

type Effort = NonNullable<AgentMediaOptions['reasoningEffort']>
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
  const settings = reasoningSettings(model, value)
  if (!settings) return null
  const { current, defaultEffort, label, maximum, slider, levels } = settings
  return (
    <MorphPopover open={open} onOpenChange={onOpenChange}>
      <MorphPopoverTrigger>
        <IconButton
          aria-label={agentMessages.chatModel.currentReasoning(label)}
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
            aria-label={agentMessages.chatModel.reset}
            className="size-8 rounded-lg text-soft"
            disabled={disabled}
            onClick={() => onChange(defaultEffort)}
          >
            <RotateCcw className="size-3.5" />
          </IconButton>
        </div>
        <div className="relative mt-2.5" data-reasoning-level={current}>
          <RangeSlider
            variant="adaptive"
            {...slider}
            onValueChange={(position) => onChange(levels[position])}
            disabled={disabled}
            className={cn(
              'ring-1 ring-foreground/8 transition-shadow duration-300 motion-reduce:transition-none',
              maximum && 'ring-primary/30',
            )}
            fillClassName={cn(
              'overflow-hidden transition-colors duration-300 motion-reduce:transition-none',
              levels.includes(current) ? fillColors[current] : 'bg-foreground/25',
            )}
            fillContent={maximum ? <AgentReasoningWave active={open && !disabled} /> : null}
            thumbClassName="bg-foreground"
          />
        </div>
      </MorphPopoverContent>
    </MorphPopover>
  )
}
