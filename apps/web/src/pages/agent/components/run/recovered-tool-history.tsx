import { useId, useState } from 'react'
import { AgentDisclosure, AgentDisclosureTrigger } from '@/components/ui/beui/agent-disclosure'
import { ToolChips } from '@/components/ui/beautiful-ui/tool-chips'
import { stepTitle } from '@/pages/agent/utils/presentation'
import { toolSummary } from '@/pages/agent/utils/timeline'
import type { AgentStep } from '@opengencanvas/client/types/agent'

export function RecoveredToolHistory({ steps }: { steps: AgentStep[] }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  if (!steps.length) return null
  return (
    <div data-slot="recovered-tool-history">
      <AgentDisclosureTrigger open={open} aria-controls={id} onClick={() => setOpen(!open)}>
        自动修复 {steps.length} 项
      </AgentDisclosureTrigger>
      <AgentDisclosure id={id} open={open}>
        {open && (
          <ToolChips
            steps={steps.map((step) => ({
              id: String(step.id),
              icon: 'run',
              label: stepTitle(step),
              chip: '已恢复',
              defaultOpen: false,
              detail: [{ text: toolSummary(step) }],
            }))}
          />
        )}
      </AgentDisclosure>
    </div>
  )
}
