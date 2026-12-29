import { agentMessages } from '@/i18n/messages/agent'
import { PersistenceContext } from '@/pages/canvas/components/context'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useContext, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { CanvasAgentBridgeContext } from '@/pages/agent/components/canvas/canvas-agent-bridge-context'
import { ToolApproval } from '@/components/ui/beui/tool-approval'
import { ImageIcon, Video } from 'lucide-react'
import { Button, ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import { MediaGenerationPreview } from '@/pages/agent/components/media/media-generation-preview'
import { MediaRequestCard } from '@/pages/agent/components/media/media-request-card'
import { decideAgentMediaBatch } from '@/pages/agent/services/agent'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { AgentMediaRequest, AgentCanvasOperation } from '@opengencanvas/client/types/agent'

export function MediaBatchCard({
  requests,
  userId,
  stale,
  preparation,
  onReload,
}: {
  requests: AgentMediaRequest[]
  userId: string
  stale: boolean
  preparation?: AgentCanvasOperation
  onReload?: () => void
}) {
  const bridge = useContext(CanvasAgentBridgeContext)
  const canvasId = useContext(PersistenceContext)?.controller.canvasId
  const client = useQueryClient()
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const first = requests[0]
  const images = requests.every((r) => r.kind === 'image')
  const pending = requests.every((r) => r.status === 'pending')
  const issue = error || (pending && requests.map((r) => bridge?.mediaIssues?.[r.id]).find(Boolean))
  const failed = preparation && ['conflict', 'rejected', 'cancelled'].includes(preparation.status)
  const reload = () =>
    client.invalidateQueries({ queryKey: ['agent-media', userId, first.sessionId] })
  const decide = async (approve: boolean) => {
    if (lock.current || stale || !pending) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      if (approve && first.canvasId) {
        if (!bridge?.approveBatch) throw new Error(agentMessages.mediaApproval.batchOriginalCanvas)
        if (preparation?.status !== 'applied')
          throw new Error(agentMessages.mediaApproval.batchPreparationUnsaved)
        await bridge.approveBatch(requests, true)
      } else
        await decideAgentMediaBatch(
          first.id,
          {
            requests: requests.map((r) => ({ id: r.id, revision: r.revision })),
            approve,
          },
          canvasId,
        )
    } catch (e) {
      setError(
        e instanceof Error && (!(e instanceof APIError) || e.status === 422)
          ? e.message
          : e instanceof APIError
            ? e.status === 409
              ? agentMessages.mediaApproval.batchRequestChanged
              : agentMessages.mediaApproval.batchResultUnknown
            : agentMessages.mediaApproval.batchFailed,
      )
    } finally {
      try {
        await reload()
      } finally {
        lock.current = false
        setBusy(false)
      }
    }
  }
  return (
    <div
      role="group"
      className="my-2 space-y-2"
      aria-label={agentMessages.mediaApproval.batchLabel}
    >
      {pending && first.permissionMode === 'manual' && !failed ? (
        <ToolApproval
          compact
          icon={images ? <ImageIcon className="size-3.5" /> : <Video className="size-3.5" />}
          title={
            images
              ? agentMessages.mediaApproval.confirmBatch.images(requests.length)
              : requests.every((r) => r.kind === 'video')
                ? agentMessages.mediaApproval.confirmBatch.videos(requests.length)
                : agentMessages.mediaApproval.confirmBatch.mixed(requests.length)
          }
          status={busy ? 'approving' : 'pending'}
          disabled={
            stale ||
            busy ||
            (!!first.canvasId && (!bridge?.approveBatch || preparation?.status !== 'applied'))
          }
          onApprove={() => void decide(true)}
          onDeny={() => void decide(false)}
        />
      ) : images ? (
        <>
          <MediaGenerationPreview
            requests={requests}
            stale={stale}
            blocked={requests.filter((r) => failed || bridge?.mediaIssues?.[r.id]).map((r) => r.id)}
            onReload={onReload ?? (() => void reload())}
          />
          {requests.map((request) => (
            <MediaRequestCard
              key={request.id}
              request={request}
              preparation={preparation}
              userId={userId}
              stale={stale}
              detailsOnly
            />
          ))}
        </>
      ) : pending && !failed ? (
        <p role="status" className="text-sm text-soft">
          {agentMessages.mediaApproval.batchPreparing(requests.length)}
        </p>
      ) : (
        requests.map((request) => (
          <MediaRequestCard
            key={request.id}
            request={request}
            preparation={preparation}
            userId={userId}
            stale={stale}
            onReload={onReload}
          />
        ))
      )}
      {first.canvasId &&
        !bridge &&
        requests.some((r) => r.status === 'pending' || r.status === 'approved') && (
          <ButtonLink variant="ghost" size="sm" href={`/canvas/${first.canvasId}`}>
            {agentMessages.mediaApproval.openCanvas}
          </ButtonLink>
        )}
      {issue && (
        <FormError>
          {issue}
          <Button variant="ghost" size="sm" onClick={() => void reload()}>
            {agentMessages.workspace.reload}
          </Button>
          {pending && !failed && bridge?.approveBatch && (
            <Button
              variant="ghost"
              size="sm"
              disabled={stale || busy}
              onClick={() => void decide(true)}
            >
              {agentMessages.mediaApproval.resumeBatch}
            </Button>
          )}
        </FormError>
      )}
    </div>
  )
}
