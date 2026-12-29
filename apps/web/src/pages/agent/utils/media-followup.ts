import type { AgentMediaOptions, AgentMediaRequest } from '@opengencanvas/client/types/agent'

export type MediaFollowupMode = NonNullable<AgentMediaOptions['followup']>['mode']

export function mediaFollowupModes(request: AgentMediaRequest): MediaFollowupMode[] {
  if (request.status !== 'approved' || !request.generationTaskId) return []
  if (['deleted', 'superseded'].includes(request.canvasResultState ?? '')) return []
  if (request.generation?.status === 'failed') return ['retry']
  if (
    request.generation?.status === 'succeeded' &&
    (!request.canvasId || request.canvasResultState === 'saved')
  )
    return ['revise', 'redo']
  return []
}

export const mediaFollowupLabels: Record<MediaFollowupMode, string> = {
  retry: '重试这张',
  redo: '重新生成',
  revise: '修改这张',
}

export function mediaFollowupPrompt(mode: MediaFollowupMode, index: number) {
  if (mode === 'revise') return `只修改第 ${index} 张图片，保留其他结果。修改要求：`
  if (mode === 'retry')
    return `只重试第 ${index} 张失败的图片，沿用原提示词、模型、参数和参考图，保留其他结果。`
  return `只重新生成第 ${index} 张图片，沿用原提示词、模型、参数和参考图，保留原结果。`
}
