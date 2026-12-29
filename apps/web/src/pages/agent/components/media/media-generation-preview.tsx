import { canvasMessages } from '@/i18n/messages/canvas'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { MediaFollowupActions } from '@/pages/agent/components/media/media-followup-actions'
import { useId, useState } from 'react'
import { ImageIcon, CircleAlert, Ban } from 'lucide-react'
import { AgentDisclosure, AgentDisclosureTrigger } from '@/components/ui/beui/agent-disclosure'
import { ImageGeneration } from '@/components/ui/beui/image-generation'
import { AgentImageResult } from '@/pages/agent/components/media/agent-image-result'
import { MediaTaskProblem } from '@/pages/agent/components/media/media-task-problem'
import { mediaSummary } from '@/pages/agent/utils/operation-presentation'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'

export function MediaGenerationPreview({
  requests,
  stale,
  blocked = [],
  onReload,
}: {
  requests: AgentMediaRequest[]
  stale: boolean
  blocked?: string[]
  onReload?: () => void
}) {
  const [open, setOpen] = useState(true)
  const id = useId()
  const active = (request: AgentMediaRequest) =>
    !blocked.includes(request.id) &&
    !['rejected', 'cancelled'].includes(request.status) &&
    !['deleted', 'superseded'].includes(request.canvasResultState ?? '') &&
    (!request.generation ||
      ['queued', 'submitting', 'processing', 'saving'].includes(request.generation.status))
  const working = requests.some(active)
  const failures = requests.flatMap((request, index) =>
    request.imageAcceptance?.status === 'failed'
      ? [{ id: request.id, text: `第 ${index + 1} 张 · ${mediaSummary(request)}` }]
      : [],
  )
  return (
    <div className="min-w-0" data-slot="media-generation-preview">
      <AgentDisclosureTrigger
        open={open}
        id={`${id}-trigger`}
        aria-controls={id}
        className="-ml-1.5 min-h-8 w-fit gap-2 px-1.5 text-sm font-medium text-soft"
        onClick={() => setOpen(!open)}
      >
        <ImageIcon aria-hidden="true" className="size-3.5" />
        图片生成
        {working && <Spinner aria-hidden="true" />}
      </AgentDisclosureTrigger>
      <AgentDisclosure role="group" id={id} open={open} aria-labelledby={`${id}-trigger`}>
        {open && (
          <div className="grid max-w-86 grid-cols-4 gap-2 py-2">
            {requests.map((request, index) => {
              const task = request.generation
              const cancelled = ['cancelled', 'rejected'].includes(request.status)
              return (
                <div
                  key={request.id}
                  className="group/output relative aspect-square min-w-0"
                  data-media-id={request.id}
                >
                  {task?.status === 'succeeded' && task.result ? (
                    <AgentImageResult request={request} stale={stale} />
                  ) : active(request) ? (
                    <div className="size-full overflow-hidden rounded-lg border border-line">
                      <ImageGeneration
                        size="fill"
                        status={
                          task?.status === 'saving'
                            ? 'refining'
                            : !task || ['queued', 'submitting'].includes(task.status)
                              ? 'queued'
                              : 'generating'
                        }
                        label={mediaSummary(request)}
                        showStatus={false}
                        resolution=""
                        interactive={false}
                      />
                    </div>
                  ) : (
                    <div
                      role="img"
                      aria-label={mediaSummary(request)}
                      className="flex size-full items-center justify-center rounded-lg border border-line bg-muted text-soft"
                    >
                      {cancelled ? (
                        <Ban aria-hidden="true" className="size-3.5" />
                      ) : (
                        <CircleAlert aria-hidden="true" className="size-3.5" />
                      )}
                    </div>
                  )}
                  {request.crewAgentId && (
                    <span
                      className="pointer-events-none absolute bottom-1 left-1 rounded bg-black/65 px-1 text-sm text-white"
                      data-crew-lead={request.crewAgentId}
                    >
                      {canvasMessages.crew.names[request.crewAgentId]}
                    </span>
                  )}
                  <MediaFollowupActions request={request} index={index + 1} stale={stale} />
                </div>
              )
            })}
          </div>
        )}
        {open &&
          requests.map((request, index) => (
            <MediaTaskProblem
              key={request.id}
              task={request.generation}
              label={requests.length > 1 ? `第 ${index + 1} 张图片` : undefined}
              onReload={onReload}
            />
          ))}
        <div role="status" className="text-sm text-warning">
          {failures.map(({ id, text }) => (
            <p key={id}>{text}</p>
          ))}
        </div>
      </AgentDisclosure>
    </div>
  )
}
