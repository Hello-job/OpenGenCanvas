import { Check, ChevronDown, PanelRightClose, Settings2, SquarePen } from 'lucide-react'
import { useState } from 'react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import type { DirectorGenerationController } from '@/pages/canvas/director/hooks/use-director-generation'

export const directorMenuClass =
  'z-[1400] max-h-[min(24rem,65dvh)] w-64 overflow-y-auto border border-border bg-popover p-2 text-sm text-foreground shadow-panel'

export function DirectorConversationHeader({
  controller: c,
  container,
  disabled,
  onCollapse,
  confirmModel,
  onConfirmModelChange,
}: {
  controller: DirectorGenerationController
  container?: HTMLElement | null
  disabled: boolean
  onCollapse: () => void
  confirmModel: boolean
  onConfirmModelChange: (confirm: boolean) => void
}) {
  const [historyOpen, setHistoryOpen] = useState(false)
  const sessions = c.conversation.data?.sessions ?? []
  const selectedId = c.conversationChoice === 'new' ? '' : c.conversation.data?.sessionId
  const selected = sessions.find((item) => item.id === selectedId)
  return (
    <header className="flex h-12 shrink-0 items-center gap-0.5 px-2">
      <Popover.Root open={historyOpen} onOpenChange={setHistoryOpen}>
        <Popover.Trigger asChild>
          <Button
            size="sm"
            variant="ghost"
            aria-label="对话记录"
            className="mr-auto min-w-0 gap-1.5 px-2"
          >
            <span className="truncate">{selected?.title || '新对话'}</span>
            <ChevronDown className="size-3.5 shrink-0" />
          </Button>
        </Popover.Trigger>
        <Popover.Portal container={container}>
          <Popover.Content
            cornerRadius="menu"
            align="start"
            sideOffset={4}
            aria-label="对话记录"
            className={directorMenuClass}
          >
            <p className="px-2 py-1 font-medium text-muted-foreground">对话记录</p>
            {sessions.map((item) => (
              <Button
                key={item.id}
                size="sm"
                variant="ghost"
                disabled={!c.canSwitchConversation}
                aria-pressed={item.id === selectedId}
                className="w-full justify-start"
                onClick={() => {
                  c.selectConversation(item.id)
                  setHistoryOpen(false)
                }}
              >
                <span className="min-w-0 flex-1 truncate text-left">{item.title}</span>
                {item.id === selectedId && <Check className="size-3.5 shrink-0" />}
              </Button>
            ))}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <IconButton
        aria-label="新对话"
        className="size-8"
        disabled={disabled || !c.canSwitchConversation}
        onClick={() => c.selectConversation('new')}
      >
        <SquarePen />
      </IconButton>
      <Popover.Root>
        <Popover.Trigger asChild>
          <IconButton aria-label="设置" className="size-8" disabled={disabled}>
            <Settings2 />
          </IconButton>
        </Popover.Trigger>
        <Popover.Portal container={container}>
          <Popover.Content
            cornerRadius="menu"
            align="end"
            sideOffset={4}
            aria-label="对话设置"
            className={directorMenuClass}
          >
            <Checkbox
              label="模型切换确认"
              checked={confirmModel}
              onCheckedChange={onConfirmModelChange}
            />
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <IconButton aria-label="收起 3D Agent" className="size-8" onClick={onCollapse}>
        <PanelRightClose />
      </IconButton>
    </header>
  )
}
