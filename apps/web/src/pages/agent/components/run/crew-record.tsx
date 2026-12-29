import { timelineToolName } from '@/pages/agent/utils/tool-names'
import { useId, useState } from 'react'
import { Clapperboard } from 'lucide-react'
import { AgentDisclosure, AgentDisclosureTrigger } from '@/components/ui/beui/agent-disclosure'
import type {
  AgentRunDetail,
  AgentCanvasOperation,
  AgentMediaRequest,
} from '@opengencanvas/client/types/agent'
import { canvasMessages } from '@/i18n/messages/canvas'
import { agentRunActive, agentStatus, stepStatus } from '@/pages/agent/utils/presentation'
import {
  canvasChanges,
  canvasReceipt,
  editSummary,
  shotSummary,
  isCrewMember,
  shotCue,
} from '@/pages/agent/utils/crew-activity'

const { activity: copy, names } = canvasMessages.crew

interface Props {
  detail: AgentRunDetail
  media: AgentMediaRequest[]
  operations: AgentCanvasOperation[]
  stale: boolean
}

// Rebuild from this turn's public receipts, including after a page reload.
// Keep a single row per shot even when polling observes several changes at once.
function records({ detail, media, operations }: Props) {
  const rows: { key: string; title: string; status: string; notes?: string[] }[] = []
  const members = detail.delegations?.filter(isCrewMember) ?? []
  for (const step of detail.steps) {
    if (step.kind !== 'tool') continue
    const member = members.find((m) => m.stepId === step.id)
    if (member) {
      const delivered = member.run.status === 'succeeded' && member.direction
      rows.push({
        key: member.id,
        title: member.title,
        status: delivered
          ? copy.delivered
          : member.run.status === 'succeeded'
            ? copy.missing
            : agentStatus(member.run),
        notes: delivered ? [delivered] : [],
      })
    }
    if (timelineToolName(step.name) === 'ogc_read_canvas' && stepStatus(step) === 'success')
      rows.push({ key: String(step.id), title: names.main, status: copy.read })
    const op = operations.find((operation) => operation.stepId === step.id)
    if (op)
      rows.push({
        key: op.id,
        title: copy.edit,
        status: canvasReceipt(op),
        notes: canvasChanges(op),
      })
    media
      .filter((m) => m.stepId === step.id)
      .forEach((m, i) => {
        const title =
          op?.batch.nodes.create.find((n) => n.id === m.canvasNodeId)?.name || copy.shot(i + 1)
        rows.push({
          key: m.id,
          title: names[m.crewAgentId ?? 'main'] + ' · ' + title,
          status: shotSummary(m, op),
        })
      })
  }
  return rows
}

export function CrewRecord(props: Props) {
  const { detail, operations, stale } = props
  const [open, setOpen] = useState(false)
  const id = useId()
  const media = props.media.filter(
    (m) => m.canvasId && m.kind === 'image' && m.runId === detail.run.id,
  )
  const active = agentRunActive(detail.run)
  if (
    !media.length &&
    !operations.some((o) => o.kind === 'edit') &&
    (active || !detail.delegations?.some(isCrewMember))
  )
    return null
  const last = operations.at(-1)
  const editing = last?.kind === 'edit' && media.every((m) => m.stepId < last.stepId)
  const cue =
    media.length && !editing
      ? shotCue(media, active && !detail.run.stopRequested, operations)
      : undefined
  const status = stale
    ? copy.stale
    : detail.run.stopRequested && active
      ? copy.stopping
      : (cue?.now ?? (last ? canvasReceipt(last) : agentStatus(detail.run)))
  return (
    <div className="min-w-0 text-sm" data-slot="crew-record">
      <AgentDisclosureTrigger
        open={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="max-w-full text-left"
      >
        <Clapperboard className="size-3.5 shrink-0" aria-hidden="true" />
        <span className="shrink-0">{copy.log}</span>
        <span className="min-w-0 whitespace-normal text-soft" role="status">
          {status}
        </span>
      </AgentDisclosureTrigger>
      {!stale && editing && <p className="truncate pl-5 text-soft">{editSummary(last)}</p>}
      {!stale && cue?.next && <p className="pl-5 text-soft">{copy.next(cue.next)}</p>}
      <AgentDisclosure id={id} open={open}>
        {open && (
          <ol className="ml-1.5 space-y-3 border-l border-line py-2 pl-4">
            {records({ ...props, media }).map((row) => (
              <li className="relative min-w-0" key={row.key}>
                <span
                  className="absolute top-1.5 -left-5 size-2 rounded-full bg-muted-foreground"
                  aria-hidden="true"
                />
                <div className="flex justify-between gap-3">
                  <span className="wrap-anywhere">{row.title}</span>
                  <span className="max-w-[60%] text-right text-soft">{row.status}</span>
                </div>
                {row.notes?.map((note, i) => (
                  <p key={i} className="wrap-anywhere whitespace-pre-wrap text-soft">
                    {note}
                  </p>
                ))}
              </li>
            ))}
          </ol>
        )}
      </AgentDisclosure>
    </div>
  )
}
