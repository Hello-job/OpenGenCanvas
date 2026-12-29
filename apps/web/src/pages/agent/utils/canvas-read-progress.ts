import { timelineToolName } from '@/pages/agent/utils/tool-names'
import type { RunTimelineEntry } from '@/pages/agent/utils/feed'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

/** Fold only contiguous pages of the same canvas revision, retaining the first row's key. */
export function mergeCanvasReads(items: RunTimelineEntry[], detail: AgentRunDetail) {
  const argumentsByCall = new Map<string, Record<string, unknown>>()
  for (const message of detail.messages) {
    if (message.role !== 'assistant' || !Array.isArray(message.content.content)) continue
    for (const value of message.content.content) {
      const block = record(value)
      if (
        block.type === 'toolCall' &&
        typeof block.name === 'string' &&
        timelineToolName(block.name) === 'ogc_read_canvas' &&
        typeof block.id === 'string'
      )
        argumentsByCall.set(block.id, record(block.arguments))
    }
  }
  const result: RunTimelineEntry[] = []
  let group: { item: RunTimelineEntry; page: Record<string, unknown> } | undefined
  for (const item of items) {
    if (item.step.kind === 'model') {
      group = undefined
      result.push(item)
      continue
    }
    const step = item.step
    const page = record(step.result?.details)
    const args = argumentsByCall.get(step.callId)
    const directory = page.readMode
      ? ['directory', 'focus'].includes(String(page.readMode))
      : args !== undefined && (!Array.isArray(args.nodeIds) || args.nodeIds.length === 0)
    const offset = page.offset ?? args?.offset ?? (args ? 0 : undefined)
    const success = step.outcome === 'success' && !step.result?.isError && Array.isArray(page.nodes)
    const pending = step.outcome === 'pending'
    if (timelineToolName(step.name) !== 'ogc_read_canvas' || !directory || (!success && !pending)) {
      group = undefined
      result.push(item)
      continue
    }
    const read = {
      ...item,
      streaming: ['queued', 'running'].includes(detail.run.status),
      canvasReadSteps: [step],
    }
    const sameSnapshot =
      pending ||
      (page.canvasId === group?.page.canvasId &&
        page.revision === group?.page.revision &&
        page.totalNodes === group?.page.totalNodes &&
        page.readMode === group?.page.readMode)
    if (group && group.page.hasMore === true && offset === group.page.nextOffset && sameSnapshot) {
      group.item.canvasReadSteps!.push(step)
      if (success) group.page = page
    } else {
      result.push(read)
      group =
        success && typeof page.canvasId === 'string' && typeof page.revision === 'number'
          ? { item: read, page }
          : undefined
    }
  }
  return result
}
