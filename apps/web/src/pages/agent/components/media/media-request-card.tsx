import { agentMessages } from '@/i18n/messages/agent'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { PersistenceContext } from '@/pages/canvas/components/context'
import { useContext, useRef, useState } from 'react'
import { CanvasAgentBridgeContext } from '@/pages/agent/components/canvas/canvas-agent-bridge-context'
import { useQueryClient } from '@tanstack/react-query'
import { ToolApproval } from '@/components/ui/beui/tool-approval'
import { ImageIcon, Video, AudioLines } from 'lucide-react'
import { Button, ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import { decideAgentMedia } from '@/pages/agent/services/agent'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { mediaSummary } from '@/pages/agent/utils/operation-presentation'
import type { AgentMediaRequest, AgentCanvasOperation } from '@opengencanvas/client/types/agent'
import { MediaGenerationPreview } from '@/pages/agent/components/media/media-generation-preview'
import { MediaTaskProblem } from '@/pages/agent/components/media/media-task-problem'

export function MediaRequestCard({
  request,
  userId,
  stale,
  preparation,
  detailsOnly = false,
  onReload,
}: {
  request: AgentMediaRequest
  userId: string
  stale: boolean
  preparation?: AgentCanvasOperation
  detailsOnly?: boolean
  onReload?: () => void
}) {
  const canvasId = useContext(PersistenceContext)?.controller.canvasId
  const client = useQueryClient()
  const bridge = useContext(CanvasAgentBridgeContext)
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const task = request.generation
  const issue =
    detailsOnly && request.status === 'pending'
      ? undefined
      : error || bridge?.mediaIssues?.[request.id]
  const automatic = request.permissionMode === 'automatic'
  const taskHasError = task?.status === 'failed' || task?.status === 'uncertain'
  const saveFailed =
    (preparation && ['conflict', 'rejected', 'cancelled'].includes(preparation.status)) ||
    ['deleted', 'superseded'].includes(request.canvasResultState ?? '')
  const generating =
    !saveFailed &&
    !issue &&
    (busy ||
      (request.status === 'pending' && automatic) ||
      (request.status === 'approved' &&
        (!task ||
          ['queued', 'submitting', 'processing', 'saving'].includes(task.status) ||
          request.canvasResultState === 'waiting')))
  const reload = async () => {
    await client.invalidateQueries({ queryKey: ['agent-media', userId, request.sessionId] })
  }
  const reloadStatus = onReload ?? (() => void reload())
  async function decide(approve: boolean) {
    if (lock.current || stale || request.status !== 'pending') return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      if (approve && request.canvasId) {
        if (!bridge) throw new Error(agentMessages.mediaApproval.originalCanvas)
        await bridge.approve(request, true)
      } else await decideAgentMedia(request.id, request.revision, approve, canvasId)
    } catch (e) {
      setError(
        e instanceof Error && (!(e instanceof APIError) || e.status === 422)
          ? e.message
          : e instanceof APIError && e.status === 409
            ? agentMessages.mediaApproval.requestChanged
            : agentMessages.mediaApproval.resultUnknown,
      )
    } finally {
      try {
        await reload()
      } finally {
        setBusy(false)
        lock.current = false
      }
    }
  }
  return (
    <div
      role="group"
      className={detailsOnly ? 'empty:hidden' : 'my-2'}
      aria-label={
        agentMessages.mediaApproval.requestLabel[request.kind] ??
        agentMessages.mediaApproval.requestLabel.video
      }
    >
      {!detailsOnly &&
        (request.status === 'pending' && !automatic && !saveFailed ? (
          <ToolApproval
            compact
            icon={
              request.kind === 'image' ? (
                <ImageIcon className="size-3.5" />
              ) : request.kind === 'audio' ? (
                <AudioLines className="size-3.5" />
              ) : (
                <Video className="size-3.5" />
              )
            }
            title={
              agentMessages.mediaApproval.confirmSingle[request.kind] ??
              agentMessages.mediaApproval.confirmSingle.video
            }
            status={busy ? 'approving' : 'pending'}
            disabled={stale || busy || (!!request.canvasId && !bridge)}
            onApprove={() => void decide(true)}
            onDeny={() => void decide(false)}
          />
        ) : request.kind === 'image' ? (
          <MediaGenerationPreview
            requests={[request]}
            stale={stale}
            blocked={saveFailed || issue ? [request.id] : []}
            onReload={reloadStatus}
          />
        ) : !taskHasError ? (
          <p role="status" className="py-1 text-sm text-soft">
            {mediaSummary(request, preparation)}
          </p>
        ) : null)}
      {!detailsOnly &&
        request.canvasId &&
        !bridge &&
        (generating || request.status === 'pending') && (
          <ButtonLink size="sm" variant="ghost" href={`/canvas/${request.canvasId}`}>
            {agentMessages.mediaApproval.openCanvas}
          </ButtonLink>
        )}
      {issue && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <Alert className="w-full">{issue}</Alert>
          <Button size="sm" variant="ghost" onClick={() => void reload()}>
            {agentMessages.workspace.reload}
          </Button>
          {request.status === 'pending' && !saveFailed && bridge && (
            <Button
              size="sm"
              variant="ghost"
              disabled={stale || busy}
              onClick={() => void decide(true)}
            >
              {agentMessages.mediaApproval.resume}
            </Button>
          )}
        </div>
      )}
      {request.kind === 'image' && ['rejected', 'cancelled'].includes(request.status) && (
        <p role="status" className="py-1 text-sm text-soft">
          {mediaSummary(request, preparation)}
        </p>
      )}
      {saveFailed && (
        <Alert className="mt-2">
          {preparation?.status === 'conflict'
            ? agentMessages.mediaApproval.canvasConflict
            : agentMessages.mediaApproval.canvasUnsaved}
        </Alert>
      )}
      {request.kind !== 'image' && <MediaTaskProblem task={task} onReload={reloadStatus} />}
      {task?.result && task.status === 'succeeded' && request.kind === 'audio' && (
        <div className="mt-2">
          {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- The provider supplies no caption track; the request prompt remains available above and native playback supports keyboard controls. */}
          <audio
            src={task.result.url}
            aria-label={agentMessages.mediaApproval.generatedAudio}
            controls
            preload="metadata"
          />
          <a
            className="inline-flex min-h-8 items-center px-3 text-sm underline"
            href={`${task.result.url}?download=1`}
            download
          >
            {agentMessages.mediaApproval.downloadAudio}
          </a>
        </div>
      )}
      {task?.result && task.status === 'succeeded' && request.kind === 'video' && (
        <div className="mt-2 overflow-hidden rounded-lg border border-line">
          <video
            src={task.result.url}
            aria-label={agentMessages.mediaApproval.generatedVideo}
            controls
            preload="metadata"
            className="max-h-72 w-full"
          >
            <track kind="captions" />
          </video>
          <a
            className="inline-flex min-h-8 items-center px-3 text-sm underline"
            href={`${task.result.url}?download=1`}
            download
          >
            {agentMessages.mediaApproval.downloadVideo}
          </a>
        </div>
      )}
    </div>
  )
}
