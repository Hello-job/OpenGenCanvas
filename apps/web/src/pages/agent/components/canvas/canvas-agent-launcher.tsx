import { agentMessages } from '@/i18n/messages/agent'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import {
  Component,
  useContext,
  useMemo,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { FloatingAgentPanel } from '@/components/agent/floating-agent-panel'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import { createCanvasContextOperation } from '@/pages/agent/components/canvas/canvas-context'
import { Minus } from 'lucide-react'
import { AgentOrb } from '@/pages/agent/components/workspace/agent-orb'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { cn } from '@opengencanvas/ui/lib/utils'
import { useStore } from 'zustand'
import { readAgentProjectDraft } from '@/pages/agent/session/project-draft'
import { CanvasMeetingContext } from './canvas-meeting'
import { MeetingButton } from '@/pages/canvas/components/crew/canvas-crew'

const meetingEntryEnabled = false

const AgentWorkspace = lazy(() =>
  import('@/pages/agent/components/workspace/agent-workspace').then((module) => ({
    default: module.AgentWorkspace,
  })),
)

class AgentPanelBoundary extends Component<
  { children: ReactNode; close: () => void },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <div className="flex items-center gap-2 p-3">
        <Alert className="flex-1">{agentMessages.canvasPanel.loadFailed}</Alert>
        <IconButton aria-label={agentMessages.workspace.minimize} onClick={this.props.close}>
          <Minus />
        </IconButton>
      </div>
    ) : (
      this.props.children
    )
  }
}

export function CanvasAgentLauncher({
  userId,
  greetingName,
  initialSessionId,
  initiallyOpen = false,
  initiallyMinimized = false,
  initialSkill,
}: {
  userId: string
  greetingName: string
  initiallyMinimized?: boolean
  initialSessionId?: string
  initiallyOpen?: boolean
  initialSkill?: string
}) {
  const editor = useCanvasEditor()
  const persistence = useContext(PersistenceContext)
  if (!persistence) throw new Error('Canvas persistence is missing')
  const context = useMemo(
    () => createCanvasContextOperation(editor, persistence.controller),
    [editor, persistence.controller],
  )
  const canvasId = persistence.controller.canvasId
  const writable = useStore(editor.session, (state) => state.writable)
  const [projectDraft] = useState(() =>
    !initialSessionId ? readAgentProjectDraft(userId, canvasId) : undefined,
  )
  const [open, setOpen] = useState(
    !initiallyMinimized && Boolean(initialSessionId || initiallyOpen),
  )
  const sessionKey = `opengencanvas:agent-session:${userId}:${canvasId}`
  const [selection, setSelection] = useState<{ key: string; id?: string }>()
  const sessionId = selection?.key === sessionKey ? selection.id : undefined
  useEffect(() => {
    let id: string | undefined
    try {
      id = initialSessionId || sessionStorage.getItem(sessionKey) || undefined
    } catch {
      /* Viewing remains available without browser storage. */
    }
    setSelection({ key: sessionKey, id })
  }, [sessionKey, initialSessionId])
  const setSessionId = useCallback(
    (id?: string) => {
      setSelection({ key: sessionKey, id })
      // This is only a view pointer. Every read/answer/save still checks the server's
      // account ownership and the page's independent canvas lease.
      try {
        if (id) sessionStorage.setItem(sessionKey, id)
        else sessionStorage.removeItem(sessionKey)
      } catch {
        /* The current view still works if storage is unavailable. */
      }
    },
    [sessionKey],
  )
  const trigger = useRef<HTMLButtonElement>(null)
  const crew = useContext(CanvasMeetingContext)
  const showMeetingButton = meetingEntryEnabled || !!crew?.meeting
  // The crew still needs a launch point for painting while the meeting entry is hidden.
  useImperativeHandle(showMeetingButton ? null : crew?.entry, () => trigger.current!, [])
  const dismiss = crew?.dismiss
  const minimize = useCallback(() => {
    dismiss?.()
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }, [dismiss])
  return (
    <>
      <IconButton
        ref={trigger}
        aria-label={agentMessages.canvasPanel.label}
        aria-expanded={open}
        aria-controls="ogc-canvas-assistant"
        className={cn(
          'size-10 rounded-full border border-transparent bg-transparent p-0 hover:bg-transparent',
          open && 'border-contrast/30',
        )}
        onClick={() => {
          if (open) minimize()
          else setOpen(true)
        }}
      >
        <AgentOrb size={38} paused={open} />
      </IconButton>
      {crew && showMeetingButton && (
        <MeetingButton
          entry={crew.entry}
          meeting={!!crew.meeting}
          toggleMeeting={() => {
            if (crew.meeting) crew.dismiss()
            else {
              setOpen(true)
              crew.meet()
            }
          }}
        />
      )}
      <FloatingAgentPanel
        open={open}
        focusOnOpen={!crew?.meeting}
        onClose={minimize}
        id="ogc-canvas-assistant"
        label={agentMessages.canvasPanel.label}
        dockToBottom
        resizable
      >
        <AgentPanelBoundary close={minimize}>
          <Suspense
            fallback={
              <div className="flex items-center justify-between p-3">
                <p role="status">{agentMessages.canvasPanel.loading}</p>
                <IconButton aria-label={agentMessages.workspace.minimize} onClick={minimize}>
                  <Minus />
                </IconButton>
              </div>
            }
          >
            <AgentWorkspace
              key={sessionKey}
              initialSkill={initialSkill}
              visible={open}
              userId={userId}
              greetingName={greetingName}
              sessionId={sessionId}
              onSessionChange={setSessionId}
              prepareCanvas={context.prepare}
              projectDraft={projectDraft}
              projectWritable={writable}
              floating
              onMinimize={minimize}
            />
          </Suspense>
        </AgentPanelBoundary>
      </FloatingAgentPanel>
    </>
  )
}
