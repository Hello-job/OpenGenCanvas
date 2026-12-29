import { integrationsMessages } from '@/i18n/messages/integrations'
import { useState } from 'react'
import { X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FeishuPanel } from '@/pages/integrations/components/feishu/feishu-panel'
import type { AgentFile } from '@opengencanvas/client/types/agent'

export function FeishuDialog({
  open,
  onOpenChange,
  userId,
  onImported,
  onBusyChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  userId: string
  onImported: (file: AgentFile) => void
  onBusyChange?: (busy: boolean) => void
}) {
  const [busy, setBusy] = useState(false)
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next)
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[150] bg-black/65" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-[151] max-h-[calc(100dvh-32px)] w-[min(520px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[var(--radius-dialog)] border border-border bg-popover px-6 pt-10 pb-6 shadow-panel"
        >
          <div className="absolute top-3 right-3">
            <Dialog.Title className="sr-only">{integrationsMessages.connectFeishu}</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton aria-label={integrationsMessages.closeFeishu} disabled={busy}>
                <X />
              </IconButton>
            </Dialog.Close>
          </div>
          <FeishuPanel
            key={userId}
            userId={userId}
            onImported={(file) => {
              onImported(file)
              onOpenChange(false)
            }}
            onBusyChange={(next) => {
              setBusy(next)
              onBusyChange?.(next)
            }}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
