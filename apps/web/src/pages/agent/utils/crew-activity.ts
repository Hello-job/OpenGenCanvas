import { isMediaCreation, timelineToolName } from '@/pages/agent/utils/tool-names'
import type {
  AgentCanvasOperation,
  AgentMediaRequest,
  AgentRunDetail,
  AgentTodoList,
} from '@opengencanvas/client/types/agent'
import { isMediaTaskActionActive, mediaTaskActionLabel } from '@/lib/media/task-actions'
import { canvasMessages } from '@/i18n/messages/canvas'
import { agentRunActive, agentStatus, stepStatus, stepTitle } from './presentation'
import { mediaSummary } from './operation-presentation'
import type { ImageCrewRole } from './image-crew'

const copy = canvasMessages.crew.activity

export type CrewCue = { role: ImageCrewRole; now: string; next?: string }
type Member = NonNullable<AgentRunDetail['delegations']>[number]

export function isCrewMember(member: Member) {
  return member.run.agentId === 'art_direction' || member.run.agentId === 'cinematography'
}

function director(now: string, next?: string): CrewCue {
  return { role: 'main', now, next }
}

// A next action is either an actual proposal, an eligible Todo or a condition
// of the frozen generation workflow. Never infer intent from model prose.
export function meetingCue(
  detail: AgentRunDetail,
  requests: AgentMediaRequest[],
  operations: AgentCanvasOperation[],
  todos: AgentTodoList | undefined,
  stale: boolean,
): CrewCue {
  const { run, steps } = detail
  if (stale) return director(copy.stale)
  if (!agentRunActive(run)) return director(agentStatus(run))
  if (run.stopRequested) return director(copy.stopping)
  if (run.status === 'waiting_input') return director(copy.ask)
  const latest = steps.at(-1)
  const op = operations.find((o) => o.runId === run.id && o.status === 'pending')
  if (op) {
    if (op.kind === 'edit' && op.permissionMode === 'manual') return director(copy.approveEdit)
    return director(copy.apply, editSummary(op))
  }
  const proposal = requests.find(
    (r) => r.runId === run.id && r.status === 'pending' && r.kind === 'image',
  )
  if (proposal) {
    const operation = operations.find(
      (o) => o.runId === run.id && o.id === proposal.canvasOperationId,
    )
    if (operation && operation.status !== 'applied') return director(canvasReceipt(operation))
    const prepared = operation?.status === 'applied'
    return director(
      prepared ? copy.prepared : copy.preparing,
      proposal.permissionMode === 'manual' ? copy.approve : copy.next(copy.submit),
    )
  }
  if (run.status === 'waiting_approval') return director(agentStatus(run))
  const members = detail.delegations?.filter(isCrewMember) ?? []
  const active = members.find((m) => agentRunActive(m.run))
  if (active) {
    const role = active.run.agentId === 'art_direction' ? 'art_direction' : 'cinematography'
    if (active.run.status !== 'running' || active.run.stopRequested)
      return { role, now: agentStatus(active.run) }
    return { role, now: copy[role], next: copy.next(copy.deliver) }
  }
  const failed = members.find((m) => m.run.status !== 'succeeded')
  if (failed)
    return {
      role: failed.run.agentId === 'art_direction' ? 'art_direction' : 'cinematography',
      now: agentStatus(failed.run),
    }
  if (latest?.kind === 'tool' && stepStatus(latest) === 'running') {
    if (timelineToolName(latest.name) === 'ogc_read_canvas') return director(copy.reading)
    if (latest.name === 'delegate_image_direction') return director(copy.briefing)
    if (isMediaCreation(latest.name)) return director(copy.preparing)
    return director(stepTitle(latest))
  }
  const delivered = members.filter((m) => m.direction && m.run.status === 'succeeded')
  if (delivered.length === 1) {
    const role = delivered[0].run.agentId === 'art_direction' ? 'art_direction' : 'cinematography'
    return {
      role,
      now: copy.delivered,
      next: role === 'art_direction' ? copy.needCamera : copy.needArt,
    }
  }
  const items = todos?.items ?? []
  const planned = items.find(
    (item) =>
      item.status === 'pending' &&
      (item.createdRunId === run.id || item.updatedRunId === run.id) &&
      item.dependsOn.every((id) => items.some((t) => t.id === id && t.status === 'completed')),
  )
  const now = delivered.length === 2 ? copy.ready : agentStatus(run)
  return director(now, planned ? copy.plan(planned.title) : undefined)
}

export function canvasChanges({ batch }: AgentCanvasOperation) {
  const { nodes, edges } = batch
  const changes: string[] = []
  if (batch.name) changes.push(copy.rename(batch.name))
  if (batch.viewport) changes.push(copy.viewport)
  nodes.create.forEach((node, i) => changes.push(copy.create(node.name || copy.newNode(i + 1))))
  nodes.update.forEach(({ changes: c }, i) => {
    const fields: string[] = []
    if (c.name) fields.push(copy.rename(c.name))
    if (c.position) fields.push(copy.move(Math.round(c.position.x), Math.round(c.position.y)))
    if (c.size) fields.push(copy.resize(c.size.width, c.size.height))
    if (c.zIndex != null) fields.push(copy.layer(c.zIndex))
    if (c.data) {
      if (c.data.text || c.data.prompt)
        fields.push(
          [c.data.text ? copy.text : copy.prompt, c.data.text || c.data.prompt].join(' · '),
        )
      else fields.push(copy.content)
    }
    changes.push([copy.item(i + 1), ...fields].join(' · '))
  })
  if (nodes.delete?.length) changes.push(copy.remove(nodes.delete.length))
  if (edges.create.length) changes.push(copy.connect(edges.create.length))
  if (edges.update.length) changes.push(copy.rewire(edges.update.length))
  if (edges.delete.length) changes.push(copy.disconnect(edges.delete.length))
  return changes
}

export function editSummary(op: AgentCanvasOperation) {
  const changes = canvasChanges(op)
  return changes.length ? copy.editSummary(changes.length, changes[0]) : copy.edit
}

export function canvasReceipt(op: AgentCanvasOperation) {
  if (op.status === 'pending' && op.permissionMode === 'manual' && op.kind === 'edit')
    return copy.approval
  return copy[op.status]
}

function shotState(r: AgentMediaRequest, operation?: AgentCanvasOperation) {
  if (r.status === 'rejected' || r.status === 'cancelled') return r.status
  if (operation && operation.status !== 'applied') return operation.status
  if (r.status === 'pending')
    return r.permissionMode === 'manual' ? 'approval' : 'pendingGeneration'
  if (!r.generation) return 'pendingGeneration'
  if (
    !r.generationTaskId ||
    r.generationTaskId !== r.generation.id ||
    r.canvasResultState === 'deleted' ||
    r.canvasResultState === 'superseded' ||
    r.generation.status === 'uncertain' ||
    r.imageAcceptance?.status === 'failed' ||
    isMediaTaskActionActive(r.generation.mediaAction)
  )
    return 'unknown'
  if (r.generation.status !== 'succeeded') return r.generation.status
  return r.canvasResultState === 'saved' ? 'saved' : 'pendingSave'
}

export function shotSummary(r: AgentMediaRequest, operation?: AgentCanvasOperation) {
  const state = shotState(r, operation)
  if (state === 'pending' && operation) return canvasReceipt(operation)
  if (state === 'unknown') {
    if (!r.generationTaskId || r.generation?.id !== r.generationTaskId) return copy.unknown
    const action = r.generation.mediaAction
    if (action && isMediaTaskActionActive(action)) return mediaTaskActionLabel(action)
    if (r.imageAcceptance?.status === 'failed' && !r.imageAcceptance.outputs.length)
      return copy.unknown
  }
  return mediaSummary(r, operation)
}

export function shotCue(
  requests: AgentMediaRequest[],
  active: boolean,
  operations: AgentCanvasOperation[] = [],
) {
  const counts = new Map<ReturnType<typeof shotState>, number>()
  for (const request of requests) {
    const operation = operations.find(
      (o) => o.runId === request.runId && o.id === request.canvasOperationId,
    )
    const key = shotState(request, operation)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const statuses = Array.from(counts, ([key, count]) =>
    key === 'saved' ? copy.saved(count, requests.length) : copy.count(count, copy[key]),
  )
  const live =
    counts.has('processing') ||
    counts.has('queued') ||
    counts.has('submitting') ||
    counts.has('saving')
  let next: string | undefined
  if (active && !counts.has('unknown') && !counts.has('failed') && !counts.has('conflict')) {
    if (counts.has('approval')) next = copy.approve
    else if (live) next = copy.afterGeneration
    else if (counts.has('pendingSave')) next = copy.awaitingSave
  }
  return director(statuses.join(' · '), next)
}
