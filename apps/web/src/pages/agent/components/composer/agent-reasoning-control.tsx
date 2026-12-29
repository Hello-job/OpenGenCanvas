import { useRef } from 'react'
import { RotateCcw } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import type { AgentMediaOptions } from '@opengencanvas/client/types/agent'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { cn } from '@opengencanvas/ui/lib/utils'
import { RangeSlider } from '@/components/ui/beui/range-slider'
import { agentMessages } from '@/i18n/messages/agent'
import { AgentReasoningWave } from '@/pages/agent/components/conversation/agent-reasoning-wave'
import type { reasoningSettings } from '@/pages/agent/utils/reasoning'

const messages = agentMessages.chatModel

export function AgentReasoningControl({
  settings,
  onChange,
  disabled,
  open,
}: {
  settings: ReturnType<typeof reasoningSettings>
  onChange: (value: NonNullable<AgentMediaOptions['reasoningEffort']>) => void
  disabled: boolean
  open: boolean
}) {
  const group = useRef<HTMLDivElement>(null)
  const reduce = useReducedMotion()
  if (!settings) return null
  const { current, defaultEffort, label, maximum, slider, levels } = settings
  const flow = maximum && (
    <motion.div
      className="absolute inset-x-0 inset-y-0.5 overflow-hidden rounded-full"
      initial={reduce ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18, ease: 'easeOut' }}
    >
      <AgentReasoningWave active={open && !disabled} />
    </motion.div>
  )
  return (
    <div
      ref={group}
      role="group"
      aria-label={messages.currentReasoning(label)}
      className="mt-2 border-t border-line pt-2"
      data-reasoning-level={current}
    >
      <div className="mb-2 flex min-h-8 items-center text-xs font-medium">
        <span>{messages.reasoning}</span>
        {current !== defaultEffort && (
          <IconButton
            aria-label={messages.reset}
            className="size-8 text-muted-foreground"
            disabled={disabled}
            onClick={() => {
              group.current?.querySelector<HTMLElement>('[role=slider]')?.focus()
              onChange(defaultEffort)
            }}
          >
            <RotateCcw className="size-3.5" />
          </IconButton>
        )}
        <span className="ml-auto">{label}</span>
      </div>
      <RangeSlider
        {...slider}
        variant="dot"
        onValueChange={(position) => onChange(levels[position])}
        disabled={disabled}
        className={cn(
          'h-7 transition-[background-color,box-shadow] duration-200 motion-reduce:transition-none',
          maximum
            ? 'bg-transparent'
            : 'bg-accent has-[:focus-visible]:ring-1 has-[:focus-visible]:ring-ring/70',
        )}
        tickClassName={cn(
          'transition-opacity duration-200 motion-reduce:transition-none',
          maximum && 'opacity-0',
        )}
        fillClassName="bg-transparent"
        fillContent={
          <>
            <div
              className={cn(
                'absolute inset-0 rounded-full bg-foreground/5 bg-[radial-gradient(var(--color-muted-foreground)_0.65px,transparent_0.8px)] bg-size-[5px_5px] transition-opacity duration-200 motion-reduce:transition-none',
                maximum ? 'opacity-0' : 'opacity-50',
              )}
            />
            {reduce ? flow : <AnimatePresence initial={false}>{flow}</AnimatePresence>}
          </>
        }
        thumbClassName={cn(
          'transition-[scale,background-color,box-shadow] duration-200 ease-out motion-reduce:transition-none',
          maximum
            ? 'scale-100 bg-white ring-ring light:shadow-[inset_0_0_0_1px_#00000021,0_1px_3px_#00000014]'
            : 'scale-[calc(8/28)] bg-foreground group-focus-visible:ring-0',
        )}
      />
    </div>
  )
}
