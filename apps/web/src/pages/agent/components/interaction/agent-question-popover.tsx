import type { ReactNode } from 'react'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { QuestionCard } from '@/pages/agent/components/interaction/question-card'
import type { AgentInteraction } from '@opengencanvas/client/types/agent'
import { cn } from '@opengencanvas/ui/lib/utils'

export function AgentQuestionPopover({
  interaction,
  userId,
  stale,
  children,
  visible,
  className,
}: {
  interaction?: AgentInteraction
  userId: string
  stale: boolean
  children: ReactNode
  visible: boolean
  className?: string
}) {
  return (
    <Popover.Root open={!!interaction}>
      <Popover.Anchor asChild>
        <div className={cn('mx-auto w-full max-w-[860px]', className)}>{children}</div>
      </Popover.Anchor>
      {interaction && (
        <Popover.Portal>
          <div hidden={!visible} inert={!visible}>
            <Popover.Content
              side="top"
              align="start"
              sideOffset={8}
              collisionPadding={12}
              sticky="always"
              updatePositionStrategy="always"
              aria-label="等待你的回答"
              onOpenAutoFocus={(event) => {
                if (!visible) event.preventDefault()
              }}
              onInteractOutside={(event) => event.preventDefault()}
              onEscapeKeyDown={(event) => event.preventDefault()}
              onCloseAutoFocus={(event) => event.preventDefault()}
              className="z-[80] flex max-h-[min(32rem,var(--radix-popover-content-available-height))] w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-24px)] flex-col rounded-[var(--radius-dialog)] shadow-panel outline-none"
            >
              <QuestionCard
                key={interaction.id}
                interaction={interaction}
                userId={userId}
                stale={stale}
              />
            </Popover.Content>
          </div>
        </Popover.Portal>
      )}
    </Popover.Root>
  )
}
