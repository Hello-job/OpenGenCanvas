import { recoveredToolSteps } from '@/pages/agent/utils/tool-recovery'
import { savedArtifacts } from '@/pages/agent/utils/presentation'
import { responseForStep } from '@/pages/agent/utils/timeline'
import { mergeCanvasReads } from '@/pages/agent/utils/canvas-read-progress'
import type {
  AgentRunDetail,
  AgentStep,
  AgentMediaRequest,
  AgentCanvasOperation,
  AgentInteraction,
} from '@opengencanvas/client/types/agent'

export type AgentFeedRecord = {
  id: string
  role: 'assistant' | 'tool'
  step: AgentStep
  text: string
  title?: string
  reasoning?: boolean
  streaming?: boolean
  canvasReadSteps?: AgentStep[]
  skillReadSteps?: AgentStep[]
  mediaBatch?: AgentMediaRequest[]
  media?: AgentMediaRequest
  operation?: AgentCanvasOperation
  question?: AgentInteraction
  delegation?: NonNullable<AgentRunDetail['delegations']>[number]
  artifactId?: string
}

/** A skill's supporting files are one activity; keep failures and other tools separate. */
function mergeSkillReads(records: AgentFeedRecord[]) {
  const result: AgentFeedRecord[] = []
  let group: AgentFeedRecord | undefined
  for (const item of records) {
    if (item.step.kind === 'model') {
      group = undefined
      result.push(item)
      continue
    }
    if (
      item.step.name !== 'read_skill_file' ||
      item.step.result?.isError ||
      !['success', 'pending'].includes(item.step.outcome)
    ) {
      group = undefined
      result.push(item)
      continue
    }
    if (group) {
      group.skillReadSteps!.push(item.step)
      group.step = item.step
    } else {
      group = { ...item, skillReadSteps: [item.step] }
      result.push(group)
    }
  }
  return result
}
/** Project committed facts into a feed; carrier tools never produce empty cards. */
export function agentFeed(
  detail: AgentRunDetail,
  media: AgentMediaRequest[],
  operations: AgentCanvasOperation[],
  pinnedQuestionId?: string,
) {
  const recovered = new Set(recoveredToolSteps(detail).map((step) => step.id))
  const requests = new Map(media.map((request) => [request.stepId, request]))
  const edits = new Map(operations.map((operation) => [operation.stepId, operation]))
  const questions = new Map(detail.interactions?.map((question) => [question.stepId, question]))
  const artifacts = new Set(savedArtifacts(detail))
  const displayedArtifacts = new Set<string>()
  const records: AgentFeedRecord[] = []
  for (const step of detail.steps) {
    if (recovered.has(step.id)) continue
    const item: AgentFeedRecord = {
      id: `${detail.run.id}:${step.id}`,
      role: 'tool',
      step,
      text: '',
    }
    if (step.kind === 'model') {
      if (step.name === 'context_compaction') {
        records.push({ ...item, role: 'assistant' })
        continue
      }
      if (step.reasoningText)
        records.push({
          ...item,
          id: `${item.id}:reasoning`,
          role: 'assistant',
          text: step.reasoningText,
          reasoning: true,
          streaming: detail.run.status === 'running' && step.outcome === 'pending',
        })
      const text = responseForStep(detail, step) || step.previewText
      if (text) records.push({ ...item, role: 'assistant', text })
      continue
    }
    const delegation = detail.delegations?.find((child) => child.stepId === step.id)
    if (delegation) {
      records.push({ ...item, role: 'assistant', delegation, title: delegation.title })
      continue
    }
    const question = questions.get(step.id)
    if (question) {
      if (question.id !== pinnedQuestionId)
        records.push({
          ...item,
          role: 'assistant',
          question,
          title: question.questions?.[0]?.title || '回答',
        })
      continue
    }
    const batch = media.filter((request) => request.stepId === step.id)
    if (batch.length > 1) {
      records.push({ ...item, role: 'assistant', mediaBatch: batch, operation: edits.get(step.id) })
      continue
    }
    const request = requests.get(step.id)
    const operation = edits.get(step.id)
    if (request) {
      records.push({
        ...item,
        role: 'assistant',
        media: request,
        operation,
      })
      continue
    }
    if (operation) {
      const approval =
        operation.status === 'pending' &&
        operation.permissionMode === 'manual' &&
        operation.kind !== 'media_prepare'
      const failed = ['conflict', 'rejected', 'cancelled'].includes(operation.status)
      records.push({ ...item, role: approval || failed ? 'assistant' : 'tool', operation })
      continue
    }
    // These proposals were rejected before submission. The agent can correct
    // them internally. Actual request and canvas receipts take priority above.
    if (
      step.outcome === 'error' &&
      step.errorCode === 'invalid_tool_arguments' &&
      ['generate_media', 'generate_media_batch'].includes(step.name) &&
      step.result?.details?.issues?.some((issue) => issue.rule === 'image_size')
    )
      continue
    if (
      step.outcome === 'error' &&
      step.errorCode === 'canvas_revision_changed' &&
      ['canvas_apply_ops', 'canvas_arrange_nodes'].includes(step.name)
    )
      continue
    const artifactId = (step.result?.details as Record<string, unknown> | undefined)?.artifactId
    if (typeof artifactId === 'string' && artifacts.has(artifactId)) {
      if (!displayedArtifacts.has(artifactId)) {
        records.push({ ...item, role: 'assistant', artifactId })
        displayedArtifacts.add(artifactId)
      }
      continue
    }
    if (
      step.outcome === 'success' &&
      !step.result?.isError &&
      ['get_todo_list', 'update_todo_list', 'wait_for_media'].includes(step.name)
    )
      continue
    records.push(item)
  }
  const visible = mergeSkillReads(mergeCanvasReads(records, detail))
  return groupActivity(visible)
}

type FeedSection =
  | { kind: 'message'; key: string; item: AgentFeedRecord }
  | { kind: 'operations'; key: string; items: AgentFeedRecord[] }
  | { kind: 'reasoning'; key: string; items: AgentFeedRecord[] }

// A receipt that needs its own controls breaks the surrounding activity group.
// The first step owns the expansion state even as new steps arrive.
function groupActivity(rows: AgentFeedRecord[]) {
  const sections: FeedSection[] = []
  for (let start = 0; start < rows.length;) {
    const item = rows[start]
    const key = item.id
    if (item.role !== 'tool' && !item.reasoning) {
      sections.push({ kind: 'message', key, item })
      start++
      continue
    }
    const reasoning = !!item.reasoning
    let end = start + 1
    while (end < rows.length && (reasoning ? rows[end].reasoning : rows[end].role === 'tool')) end++
    sections.push({
      kind: reasoning ? 'reasoning' : 'operations',
      key,
      items: rows.slice(start, end),
    })
    start = end
  }
  return sections
}
