// Adapted from open-ai-canvas's agent-tool-presentation / agent-operation-feed (MIT).
// Presentation only: persisted business receipts remain the source of truth.
import { stepTitle } from '@/pages/agent/utils/presentation'
import { toolSummary } from '@/pages/agent/utils/timeline'
import type { AgentFeedRecord } from '@/pages/agent/utils/feed'
import type { AgentMediaRequest, AgentCanvasOperation } from '@openmera/client/types/agent'

export function operationCategory(item: AgentFeedRecord) {
  if (item.media || item.step.name === 'save_creative_draft') return 'create'
  if (item.operation || ['canvas_apply_ops', 'canvas_arrange_nodes'].includes(item.step.name))
    return 'edit'
  if (/^(get_|read_|list_|canvas_get_|canvas_read_|studio_read_)/.test(item.step.name))
    return 'read'
  return 'other'
}

export const operationCategoryLabels = {
  read: '读取信息',
  create: '创建节点',
  edit: '操作画布',
  other: '执行工具',
} as const

export function operationFailed(item: AgentFeedRecord) {
  return (
    item.step.result?.isError === true ||
    ['error', 'uncertain', 'interrupted'].includes(item.step.outcome) ||
    (!!item.operation && ['conflict', 'rejected', 'cancelled'].includes(item.operation.status)) ||
    (!!item.media &&
      (['rejected', 'cancelled'].includes(item.media.status) ||
        ['failed', 'uncertain'].includes(item.media.generation?.status ?? '') ||
        item.media.imageAcceptance?.status === 'failed' ||
        ['deleted', 'superseded'].includes(item.media.canvasResultState ?? '')))
  )
}

export function operationPending(item: AgentFeedRecord) {
  if (operationFailed(item)) return false
  if (item.media)
    return (
      item.media.generation?.status !== 'succeeded' ||
      (!!item.media.canvasId && item.media.canvasResultState !== 'saved')
    )
  if (item.operation) return item.operation.status === 'pending'
  return item.step.outcome === 'pending'
}

export function mediaSummary(media: AgentMediaRequest, operation?: AgentCanvasOperation) {
  const kind = media.kind === 'image' ? '图片' : media.kind === 'audio' ? '音频' : '视频'
  if (media.status === 'cancelled') return `${kind}生成已取消`
  if (media.status === 'rejected') return `${kind}生成已拒绝`
  if (operation?.status === 'conflict') return '画布保存冲突'
  if (operation?.status === 'rejected') return '画布保存已拒绝'
  if (operation?.status === 'cancelled') return '画布保存已取消'
  if (media.canvasResultState === 'deleted') return '输出节点已删除，素材保留'
  if (media.canvasResultState === 'superseded') return '节点已有新任务，素材保留'
  if (media.generation?.status === 'failed') return `${kind}生成失败`
  if (media.generation?.status === 'uncertain') return `${kind}生成结果未知`
  const acceptance = media.imageAcceptance
  if (acceptance?.status === 'failed') {
    if (acceptance.errorCode === 'image_output_count_mismatch')
      return `图片数量不符（实际 ${acceptance.outputs.length} 张，要求 1 张）`
    const output = acceptance.outputs[0]
    if (output)
      return `尺寸不符（${output.width} × ${output.height}，要求 ${acceptance.expectedWidth} × ${acceptance.expectedHeight}）`
  }
  if (media.generation?.status === 'succeeded')
    return media.canvasResultState === 'saved'
      ? `${kind}已保存到画布`
      : media.canvasId
        ? `${kind}已生成，等待画布保存`
        : `${kind}已生成`
  if (media.status === 'pending')
    return media.permissionMode === 'manual' ? `等待批准生成${kind}` : `准备生成${kind}`
  return `${kind}${
    media.generation
      ? { queued: '排队中', submitting: '提交中', processing: '生成中', saving: '归档中' }[
          media.generation.status
        ]
      : '准备中'
  }`
}

export function operationSummary(item: AgentFeedRecord) {
  const { media, operation, step } = item
  if (media) return mediaSummary(media, operation)
  if (operation)
    return `${stepTitle(step)} · ${{ pending: '保存中', applied: '已保存', conflict: '保存冲突', rejected: '已拒绝', cancelled: '已取消' }[operation.status]}`
  if (step.outcome === 'pending') return operationCategory(item) === 'read' ? '读取中' : '处理中'
  if (step.outcome === 'uncertain') return `${stepTitle(step)} · 结果未知`
  if (step.outcome === 'interrupted') return `${stepTitle(step)} · 已中断`
  if (step.result?.isError && !step.errorCode) return `${stepTitle(step)}未完成`
  return toolSummary(step) || stepTitle(step)
}

/** Links come only from public receipts; never turn arbitrary tool input into node actions. */
export function operationTargets(item: AgentFeedRecord) {
  if (item.media?.canvasNodeId)
    return [
      {
        id: item.media.canvasNodeId,
        title:
          item.media.prompt?.split(/[，。,\n]/)[0].slice(0, 32) ||
          (item.media.kind === 'image'
            ? '查看图片'
            : item.media.kind === 'audio'
              ? '播放音频'
              : '查看视频'),
      },
    ]
  if (!item.operation || item.operation.status !== 'applied') return []
  return [
    ...item.operation.batch.nodes.create.map((node) => ({ id: node.id, title: node.name })),
    ...item.operation.batch.nodes.update.map((node, index) => ({
      id: node.id,
      title: node.changes.name ? `${node.changes.name} ${index + 1}` : `查看节点 ${index + 1}`,
    })),
  ]
}
