import { isCanvasEdit, timelineToolName } from '@/pages/agent/utils/tool-names'
import type {
  AgentRun,
  AgentRunDetail,
  AgentStep,
  AgentMediaRequest,
} from '@opengencanvas/client/types/agent'
import type { studioMessages } from '@/i18n/messages/agent-studio'

export type StudioRole = keyof typeof studioMessages.roles
export type Activity = keyof typeof studioMessages.activity
export type Worker = { id: string; role: StudioRole; activity: Activity }
export type Handoff = { key: string; from: string; to: string; assignment?: boolean }
export type StudioFrame = { id: string; workers: Worker[]; handoffs: Handoff[]; offline: boolean }
export type StudioSource = {
  run: AgentRun
  detail?: AgentRunDetail
  media: readonly AgentMediaRequest[]
  stale: boolean
}
type Child = NonNullable<AgentRunDetail['delegations']>[number]

export function isWorking(activity: Activity) {
  return [
    'thinking',
    'writing',
    'reading',
    'coding',
    'drawing',
    'filming',
    'mixing',
    'reviewing',
    'working',
  ].includes(activity)
}

function roleOf(agentId: string): StudioRole {
  switch (agentId) {
    case 'main':
    case 'art_direction':
    case 'cinematography':
    case 'code':
    case 'character_design':
    case 'storyboard':
    case 'audio':
      return agentId
    default:
      return 'assistant'
  }
}

function workingMode(run: AgentRun, steps: AgentStep[]): Activity {
  const step = steps.at(-1)
  if (step?.kind === 'tool' && step.outcome === 'pending') {
    const tool = timelineToolName(step.name)
    if (tool.startsWith('code_') || tool === 'execute_skill_script') return 'coding'
    if (tool.startsWith('review_') || tool.startsWith('check_')) return 'reviewing'
    if (
      tool === 'ogc_read_canvas' ||
      /^(get_|list_|read_|feishu_|inspect_|canvas_read|canvas_get|studio_read)/.test(tool)
    )
      return 'reading'
    if (isCanvasEdit(tool) || tool.startsWith('canvas_') || tool.startsWith('studio_'))
      return 'drawing'
    if (tool.startsWith('save_') || tool.startsWith('submit_')) return 'writing'
    return 'working'
  }
  if (run.phase === 'thinking') return 'thinking'
  if (run.phase === 'responding') return 'writing'
  switch (run.agentId) {
    case 'code':
      return 'coding'
    case 'art_direction':
    case 'character_design':
    case 'storyboard':
      return 'drawing'
    case 'cinematography':
      return 'filming'
    case 'audio':
      return 'mixing'
    default:
      return 'working'
  }
}

function activity(run: AgentRun, steps: AgentStep[]): Activity {
  if (run.status === 'cancelled' || run.status === 'interrupted') return 'stopped'
  if (run.status === 'failed' || run.status === 'uncertain' || run.status === 'blocked')
    return 'issue'
  if (run.status === 'succeeded') return 'done'
  if (run.stopRequested || run.phase === 'stopping') return 'stopping'
  if (run.status === 'waiting_input' || run.status === 'waiting_approval') return 'approval'
  if (run.status === 'queued') return 'queued'
  if (run.status === 'waiting_external') return 'waiting'
  return workingMode(run, steps)
}

function hasDelivery(child: Child, steps: AgentStep[]) {
  const { run } = child
  if (run.status !== 'succeeded' || run.stopRequested) return false
  if (child.direction?.trim()) return true
  if (child.publications.some((p) => p.runId === run.id && p.files.length > 0)) return true
  if (
    child.todos?.items.some(
      (t) => t.updatedRunId === run.id && t.status === 'completed' && t.artifactId,
    )
  )
    return true
  return steps.some((step) => {
    if (
      step.id !== child.stepId ||
      step.kind !== 'tool' ||
      step.status !== 'completed' ||
      step.outcome !== 'success' ||
      step.result?.isError
    )
      return false
    const receipt = step.result?.details
    return (
      receipt?.childRunId === run.id &&
      receipt.delegationId === child.id &&
      receipt.complete === true &&
      Boolean(receipt.draft || receipt.artifactId)
    )
  })
}

function mediaActivity(requests: AgentMediaRequest[]): Activity | undefined {
  const active = requests.filter(
    (r) =>
      r.status === 'approved' &&
      r.generationTaskId &&
      r.generationTaskId === r.generation?.id &&
      !['deleted', 'superseded'].includes(r.canvasResultState ?? ''),
  )
  const busy = active.find((r) =>
    ['processing', 'submitting', 'saving'].includes(r.generation!.status),
  )
  if (busy) return busy.kind === 'audio' ? 'mixing' : busy.kind === 'video' ? 'filming' : 'drawing'
  if (active.some((r) => r.generation?.status === 'queued')) return 'queued'
  if (active.some((r) => r.generation?.status === 'succeeded' && r.canvasResultState === 'waiting'))
    return 'waiting'
  return undefined
}

// Only public state crosses this boundary. No prompt, step result, filename,
// artifact body, preview URL or model response reaches the animation.
export function studioFrame({ run, detail, media, stale }: StudioSource): StudioFrame {
  const valid =
    detail?.run.id === run.id && detail.run.sessionId === run.sessionId ? detail : undefined
  const root =
    valid &&
    valid.run.eventCursor >= run.eventCursor &&
    !run.stopRequested &&
    !['cancelled', 'interrupted', 'uncertain', 'failed', 'blocked', 'succeeded'].includes(
      run.status,
    )
      ? valid.run
      : run
  const offline = stale || !valid
  const rootState = activity(root, valid?.steps ?? [])
  const halted = ['issue', 'stopping', 'stopped'].includes(rootState)
  const children =
    valid?.delegations?.filter(
      (c) =>
        c.parentRunId === root.id &&
        c.run.parentRunId === root.id &&
        c.run.rootRunId === root.rootRunId &&
        c.run.id === c.childRunId &&
        c.run.id !== root.id,
    ) ?? []
  const relevant = media.filter((r) => r.sessionId === root.sessionId && r.runId === root.id)
  const handoffs: Handoff[] = []
  const workers: Worker[] = []
  function add(member: AgentRun, state: Activity) {
    const requests = relevant.filter(
      (r) =>
        (r.crewRunId ?? r.runId) === member.id &&
        (!r.crewAgentId || r.crewAgentId === member.agentId),
    )
    if (offline) state = 'offline'
    else if (halted) state = rootState
    else if (!['issue', 'stopping', 'stopped', 'approval'].includes(state)) {
      const mediaState = mediaActivity(requests)
      if (mediaState) state = mediaState
      else if (member.id !== root.id && rootState === 'done' && isWorking(state)) state = 'idle'
    }
    workers.push({ id: member.id, role: roleOf(member.agentId), activity: state })
  }
  add(root, rootState)
  for (const child of children) {
    add(child.run, activity(child.run, child.steps))
    if (offline || halted || !valid || child.run.stopRequested) continue
    if (child.run.status === 'running' && rootState !== 'done') {
      handoffs.push({
        key: 'assignment/' + child.id,
        from: root.id,
        to: child.run.id,
        assignment: true,
      })
    } else if (hasDelivery(child, valid.steps)) {
      handoffs.push({ key: child.id, from: child.run.id, to: root.id })
    }
  }
  return { id: root.id, workers, handoffs, offline }
}
