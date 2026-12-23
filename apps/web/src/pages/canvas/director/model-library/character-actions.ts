import type { DirectorCharacterActionId, DirectorCharacterModelId } from '@/types/director'

export const directorCharacterActions: ReadonlyArray<{
  id: DirectorCharacterActionId
  label: string
}> = [
  { id: 'none', label: '无动作' },
  { id: 'walk-cycle', label: '正常行走' },
  { id: 'run-cycle', label: '跑步' },
  { id: 'crouch-cycle', label: '蹲下起立' },
  { id: 'side-step-left', label: '左跨步' },
  { id: 'jump-cycle', label: '原地跳跃' },
  { id: 'wave-cycle', label: '挥手打招呼' },
]

const xbotClips: Partial<Record<DirectorCharacterActionId, string>> = {
  'crouch-cycle': 'sneak_pose',
  'jump-cycle': 'idle',
  'run-cycle': 'run',
  'side-step-left': 'walk',
  'walk-cycle': 'walk',
  'wave-cycle': 'agree',
}

const robotClips: Partial<Record<DirectorCharacterActionId, string>> = {
  'crouch-cycle': 'Sitting',
  'jump-cycle': 'Jump',
  'run-cycle': 'Running',
  'side-step-left': 'Walking',
  'walk-cycle': 'Walking',
  'wave-cycle': 'Wave',
}

export function getCharacterActionClipName(
  modelId: DirectorCharacterModelId,
  actionId: DirectorCharacterActionId | undefined,
) {
  if (!actionId || actionId === 'none') return null
  return modelId === 'robot-expressive'
    ? (robotClips[actionId] ?? null)
    : modelId === 'xbot'
      ? (xbotClips[actionId] ?? null)
      : null
}
