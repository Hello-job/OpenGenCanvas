import type { Ref } from 'react'
import { meetingCue } from '@/pages/agent/utils/crew-activity'
import type {
  AgentRunDetail,
  AgentCanvasOperation,
  AgentTodoList,
  AgentMediaRequest,
} from '@opengencanvas/client/types/agent'
import { canvasMessages } from '@/i18n/messages/canvas'
import { imageCrewRoles } from '@/pages/agent/utils/image-crew'
import { agentRunActive, agentStatus } from '@/pages/agent/utils/presentation'

export function ImageCrewLine({
  anchor,
  detail,
  followup,
  media,
  operations,
  todos,
  stale,
}: {
  anchor: Ref<HTMLDivElement>
  detail?: AgentRunDetail
  followup: boolean
  media: AgentMediaRequest[]
  operations: AgentCanvasOperation[]
  todos?: AgentTodoList
  stale: boolean
}) {
  const messages = canvasMessages.crew
  const cue = detail && meetingCue(detail, media, operations, todos, stale)
  const speaker = cue?.role
  return (
    <div ref={anchor} className="pb-[min(76px,10dvh)] text-center text-sm">
      {cue ? (
        <div
          className="relative mx-auto mb-2 w-fit max-w-full min-w-40 rounded-[var(--radius-control)] bg-accent px-3 py-1.5"
          role="status"
          data-crew-speaker={cue.role}
        >
          <p className="truncate font-medium">
            {messages.names[cue.role]} · {cue.now}
          </p>
          {cue.next && <p className="truncate text-soft">{cue.next}</p>}
          <span
            aria-hidden="true"
            className="absolute -bottom-1 left-1/2 -ml-1 size-2 rotate-45 bg-accent"
            style={{
              marginLeft: `calc(-4px + ${imageCrewRoles.indexOf(cue.role) - 1} * min(55px,7.2dvh))`,
            }}
          />
        </div>
      ) : followup ? (
        <p className="mx-2 mb-1 text-muted-foreground">{messages.followup}</p>
      ) : null}
      <div className="flex justify-center" aria-live="polite">
        {imageCrewRoles.map((role) => {
          const run =
            role === 'main'
              ? detail?.run
              : detail?.delegations?.find((d) => d.run.agentId === role)?.run
          const label = messages.names[role]
          const status = run ? agentStatus(run) : messages.standby
          return (
            <span
              key={role}
              className={`inline-flex w-[min(55px,7.2dvh)] items-center justify-center gap-1 ${speaker === role ? 'font-medium text-foreground' : 'text-soft'}`}
              title={status}
              data-agent-id={role}
              data-run-id={run?.id}
            >
              <span
                aria-hidden="true"
                className={`size-1.5 rounded-full ${!run ? 'bg-muted-foreground/30' : run.status === 'succeeded' ? 'bg-emerald-500' : agentRunActive(run) ? 'bg-foreground' : 'bg-error'}`}
              />
              {label}
              <span className="sr-only"> {status}</span>
            </span>
          )
        })}
      </div>
    </div>
  )
}
