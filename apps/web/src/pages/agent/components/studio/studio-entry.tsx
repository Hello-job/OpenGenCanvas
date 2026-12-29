import { Component, lazy, Suspense, useState, type ReactNode } from 'react'
import { ArrowLeft, Gamepad2 } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { studioMessages as copy } from '@/i18n/messages/agent-studio'
import { studioFrame, type StudioSource } from '../../utils/studio-activity'
import './studio.css'

const StudioRoom = lazy(() => import('./studio-room'))

class SceneBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <p className="p-20 text-white">{copy.unavailable}</p>
    ) : (
      this.props.children
    )
  }
}

export function StudioEntry(source: StudioSource) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <IconButton
        title={copy.open}
        aria-label={copy.open}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Gamepad2 />
      </IconButton>
      {open && (
        <Dialog.Portal>
          <Dialog.Overlay className="z-[120] bg-black/70 backdrop-blur-sm" />
          <Dialog.Content className="studio-window" aria-describedby={undefined}>
            <Dialog.Title className="sr-only">{copy.title}</Dialog.Title>
            <Dialog.Close className="studio-exit">
              <ArrowLeft />
              {copy.close}
            </Dialog.Close>
            <SceneBoundary>
              <Suspense fallback={<p className="p-20 text-white">{copy.loading}</p>}>
                <StudioRoom frame={studioFrame(source)} />
              </Suspense>
            </SceneBoundary>
          </Dialog.Content>
        </Dialog.Portal>
      )}
    </Dialog.Root>
  )
}
