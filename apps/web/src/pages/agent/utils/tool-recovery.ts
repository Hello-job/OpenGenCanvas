import type { AgentRunDetail, AgentStep } from '@opengencanvas/client/types/agent'

type RecordValue = Record<string, unknown>
function record(value: unknown): RecordValue | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined
}
function records(value: unknown): RecordValue[] {
  return Array.isArray(value) ? value.map(record).filter((item) => item !== undefined) : []
}

function callArguments(detail: AgentRunDetail) {
  const calls = new Map<string, RecordValue>()
  for (const message of detail.messages) {
    if (message.role !== 'assistant') continue
    for (const block of records(message.content.content)) {
      const args = record(block.arguments)
      if (block.type === 'toolCall' && typeof block.id === 'string' && args)
        calls.set(block.id, args)
    }
  }
  return calls
}

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
function taskMatches(change: RecordValue, task: RecordValue) {
  const status = change.status
  if (
    status !== undefined &&
    status !== task.status &&
    !(status === 'in_progress' && task.status === 'completed')
  )
    return false
  for (const key of ['title', 'position', 'requiresArtifact', 'artifactId']) {
    if (change[key] !== undefined && change[key] !== task[key]) return false
  }
  if (typeof change.summary === 'string' && change.summary.trim() && !task.summary) return false
  if (Array.isArray(change.dependsOn)) {
    // Placeholder IDs cannot identify a dependency. Real requested dependencies must be preserved.
    const requested = change.dependsOn.filter((id) => typeof id === 'string' && uuid.test(id))
    if (!requested.every((id) => Array.isArray(task.dependsOn) && task.dependsOn.includes(id)))
      return false
  }
  return true
}

function todoRecovered(args: RecordValue, steps: AgentStep[]) {
  const changes = records(args.changes)
  if (!changes.length || changes.length !== (args.changes as unknown[]).length) return false
  return steps.some((step) => {
    const tasks = records(step.result?.details?.items)
    return changes.every((change) => {
      // Unknown or ambiguous targets are never inferred from a successful run/tool of the same name.
      const matches = tasks.filter((task) =>
        typeof change.taskId === 'string'
          ? task.id === change.taskId
          : typeof change.title === 'string' && task.title === change.title,
      )
      return matches.length === 1 && taskMatches(change, matches[0])
    })
  })
}

/** Derive recovery from durable receipts and original targets, including historical runs. */
export function recoveredToolSteps(detail: AgentRunDetail): AgentStep[] {
  const calls = callArguments(detail)
  return detail.steps.filter((step) => {
    if (step.kind !== 'tool' || step.outcome !== 'error') return false
    const args = calls.get(step.callId)
    if (!args) return false
    const later = detail.steps.filter(
      (next) =>
        next.id > step.id &&
        next.name === step.name &&
        next.outcome === 'success' &&
        !next.result?.isError,
    )
    if (step.name === 'update_todo_list') return todoRecovered(args, later)
    if (step.errorCode !== 'invalid_tool_arguments') return false
    if (step.name === 'request_user_input') {
      const questions = records(args.questions)
      return (
        questions.length > 0 &&
        questions.every(
          (question) =>
            typeof question.id === 'string' &&
            detail.interactions?.some(
              (interaction) =>
                interaction.stepId > step.id &&
                ['pending', 'answered'].includes(interaction.status) &&
                interaction.questions.some((item) => item.id === question.id) &&
                detail.steps.some(
                  (next) =>
                    next.id === interaction.stepId &&
                    next.name === step.name &&
                    ['pending', 'success'].includes(next.outcome) &&
                    !next.result?.isError,
                ),
            ),
        )
      )
    }
    if (step.name === 'read_skill_file')
      return later.some((next) => calls.get(next.callId)?.path === args.path)
    return false
  })
}
