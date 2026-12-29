import type { components } from '@opengencanvas/contracts'

type MediaTaskAction = components['schemas']['MediaTaskAction']

export function isMediaTaskActionActive(action?: MediaTaskAction) {
  return action?.status === 'queued' || action?.status === 'checking'
}

export function mediaTaskActionLabel(action: MediaTaskAction) {
  if (isMediaTaskActionActive(action))
    return action.operation === 'cancel' ? '取消核对中' : '回查中'
  if (action.status === 'confirmed') return '已取消'
  if (action.status === 'completed') return action.operation === 'recover' ? '已找回' : '上游已完成'
  if (action.status === 'uncertain')
    return action.operation === 'cancel' ? '取消待核对' : '回查超时'
  return action.operation === 'cancel' ? '取消失败' : '回查失败'
}
