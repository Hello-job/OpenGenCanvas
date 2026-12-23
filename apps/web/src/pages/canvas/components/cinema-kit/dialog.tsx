import { useState, type ReactElement, type ReactNode } from 'react'
import * as Dialog from '@openmera/ui/components/ui/dialog'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { X } from 'lucide-react'
import { videoCinemaMessages as messages } from '@/i18n/messages/video-cinema'
import './cinema-kit.css'
import './video/reels.css'

export function CinemaDialog({
  title,
  trigger,
  reset,
  studio = false,
  viewfinder = false,
  children,
}: {
  title: string
  trigger: ReactElement
  studio?: boolean
  viewfinder?: boolean
  reset?: () => void
  children: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="canvas-cinema-overlay fixed inset-0 z-[130] bg-black/65" />
        <Dialog.Content
          aria-describedby={undefined}
          data-studio={studio || undefined}
          data-viewfinder={viewfinder || undefined}
          data-canvas-controls
          inert={!open}
          onKeyDown={(event) => event.stopPropagation()}
          className="canvas-cinema-dialog nodrag nopan nowheel fixed top-1/2 left-1/2 z-[131] flex max-h-[min(82dvh,650px)] w-[min(780px,calc(100vw-24px))] -translate-1/2 flex-col gap-4 overflow-hidden rounded-dialog border border-line bg-popover p-4 text-sm text-foreground shadow-panel sm:p-6"
        >
          {!viewfinder && (
            <header className="flex items-center justify-between">
              <Dialog.Title className="font-medium">{title}</Dialog.Title>
              {reset && (
                <Button
                  variant="secondary"
                  size="sm"
                  className="mr-2 ml-auto rounded-[var(--radius-action)]"
                  onClick={() => {
                    reset()
                    if (!studio) setOpen(false)
                  }}
                >
                  {messages.reset}
                </Button>
              )}
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" aria-label={'关闭' + title}>
                  <X className="size-3.5" />
                </Button>
              </Dialog.Close>
            </header>
          )}
          {studio && !viewfinder ? (
            <div className="reel-body">{children(() => setOpen(false))}</div>
          ) : (
            children(() => setOpen(false))
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

export const kitButtonClass =
  'h-11 min-w-0 flex-1 justify-start gap-1 rounded-control bg-field px-1.5 font-normal text-soft hover:bg-surface-hover sm:gap-2 sm:px-3'
