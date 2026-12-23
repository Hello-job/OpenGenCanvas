import {
  operationFailed,
  operationPending,
  operationSummary,
  operationTargets,
} from '@/pages/agent/utils/operation-presentation'
import type { AgentFeedRecord } from '@/pages/agent/utils/feed'
import type { CanvasResourceReference } from '@/pages/agent/open-ai-canvas/types'

const toolNames: Record<string, string> = {
  read_skill_file: 'skill_read_file',
  list_models: 'model_list',
  list_available_models: 'model_list',
  get_media_result: 'task_get',
  wait_for_media: 'task_get',
}
/** The copied renderer accepts event receipts; persisted OpenGenCanvas state remains authoritative. */
export function sourceOperation(
  item: AgentFeedRecord,
  references: CanvasResourceReference[],
  issue?: string,
) {
  const failed = operationFailed(item) || !!issue
  return {
    id: item.id,
    role: 'tool' as const,
    title: item.step.name,
    text: issue || operationSummary(item),
    detail: {
      toolName: toolNames[item.step.name] ?? item.step.name,
      eventType: failed
        ? 'tool_failed'
        : operationPending(item)
          ? 'tool_started'
          : 'tool_completed',
      publicSummary: issue || operationSummary(item),
      actions: operationTargets(item)
        .filter((target) => references.some((ref) => ref.nodeId === target.id))
        .map((target) => ({
          nodeId: target.id,
          title: references.find((ref) => ref.nodeId === target.id)?.title ?? target.title,
          nodeType: references.find((ref) => ref.nodeId === target.id)?.sourceType,
          action: item.media
            ? operationPending(item)
              ? 'generating'
              : failed
                ? 'failed'
                : 'generated'
            : 'updated',
        })),
    },
  }
}
