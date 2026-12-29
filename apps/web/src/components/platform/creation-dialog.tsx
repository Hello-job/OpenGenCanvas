import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { cn } from '@opengencanvas/ui/lib/utils'

export function CreationDialog({
  title,
  open,
  onOpenChange,
  children,
  wide = false,
}: {
  title: string
  open: boolean
  onOpenChange: (open: boolean) => void
  wide?: boolean
  children: ReactNode
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/65" />
        <Dialog.Content
          aria-describedby={undefined}
          className={cn(
            'fixed inset-x-3 top-[12vh] z-50 mx-auto grid max-h-[78dvh] max-w-2xl gap-4 overflow-y-auto rounded-3xl border border-line bg-popover p-5 text-sm shadow-panel',
            wide && 'max-w-[960px] md:left-[15rem]',
          )}
        >
          <header className="flex items-center justify-between">
            <Dialog.Title className="font-semibold">{title}</Dialog.Title>
            <Dialog.Close asChild>
              <IconButton aria-label={'关闭' + title}>
                <X />
              </IconButton>
            </Dialog.Close>
          </header>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
