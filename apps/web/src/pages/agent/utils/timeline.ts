import { timelineToolName } from '@/pages/agent/utils/tool-names'
import { agentErrorMessage, publicText } from '@/pages/agent/utils/presentation'
import type { AgentRunDetail, AgentStep } from '@opengencanvas/client/types/agent'

export function responseForStep(detail: AgentRunDetail, step: AgentStep) {
  const direct = detail.messages.find(
    (message) => message.role === 'assistant' && message.content.stepId === step.id,
  )
  if (direct) return publicText(direct.content)
  // Historical messages predate the explicit checkpoint-to-step link.
  const legacy = detail.messages
    .filter((message) => message.role === 'assistant' && message.content.stepId === undefined)
    .find((message) => {
      const time = Date.parse(message.createdAt)
      return (
        detail.steps
          .filter((item) => item.kind === 'model' && Date.parse(item.createdAt) <= time)
          .at(-1)?.id === step.id
      )
    })
  return legacy ? publicText(legacy.content) : ''
}

export function toolSummary(step: AgentStep) {
  if (step.errorCode)
    return step.result?.details?.issues?.[0]?.message || agentErrorMessage(step.errorCode)
  if (step.outcome !== 'success') return ''
  const details = step.result?.details as Record<string, unknown> | undefined
  if (step.name === 'studio_read_scene') return '场景已读取'
  if (step.name === 'studio_build_scene')
    return details?.prepared === true ? '场景已构建' : '构建未完成'
  if (step.name === 'studio_edit_scene')
    return details?.prepared === true ? '编辑已准备' : '编辑未完成'
  if (step.name === 'read_skill_file')
    return typeof details?.path === 'string' ? `已读取 ${details.path}` : '技能资料目录已读取'
  if (step.name === 'save_creative_draft') return '草稿已保存'
  if (timelineToolName(step.name) === 'ogc_read_canvas') {
    if (!Array.isArray(details?.nodes)) return '已读取'
    const count = details.nodes.length
    const total = details.totalNodes
    return typeof total === 'number' && total > count
      ? `读取了 ${count} / ${total} 个节点`
      : `读取了 ${count} 个节点`
  }
  if (step.name === 'canvas_read_text') return ''
  if (step.name === 'list_available_models') return '可用型号已核对'
  if (step.name === 'get_todo_list') return '当前计划已读取'
  if (step.name === 'update_todo_list') return '计划已更新'
  if (step.name === 'wait_for_media') return '生成结果已核对'
  if (step.name === 'get_media_result') return '已读取任务状态'
  return '操作已完成'
}
