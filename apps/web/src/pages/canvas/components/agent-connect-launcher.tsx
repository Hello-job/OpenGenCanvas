import { useContext, useState } from 'react'
import { useStore } from 'zustand'
import { useNavigate } from '@tanstack/react-router'
import { Plug } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import { AgentConnectDialog } from '@/pages/connections/components/agent-connect-dialog'

export function CanvasAgentConnectLauncher() {
  const store = useCanvasEditor()
  const persistence = useContext(PersistenceContext)
  const name = useStore(store.document, (state) => state.name)
  const writable = useStore(store.session, (state) => state.writable)
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  if (!persistence || (!writable && !open)) return null
  return (
    <div data-canvas-controls className="absolute top-4 right-4 z-10 max-sm:top-18">
      <AgentConnectDialog
        open={open}
        onOpenChange={setOpen}
        canvas={{ id: persistence.controller.canvasId, name }}
        canSaveAndLeave={writable}
        trigger={
          writable && (
            <IconButton
              aria-label="连接 Agent"
              tooltipDisabled={open}
              className="size-10 rounded-[var(--radius-navigation)] border border-border bg-surface-dim hover:bg-muted"
            >
              <Plug />
            </IconButton>
          )
        }
        onSaveAndLeave={async () => {
          await persistence.controller.flush()
          if (persistence.controller.dirty) throw new Error('画布尚未保存完成')
          await navigate({ to: '/workbench' })
        }}
      />
    </div>
  )
}
