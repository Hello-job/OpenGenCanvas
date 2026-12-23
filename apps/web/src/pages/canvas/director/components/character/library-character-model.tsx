import type { DirectorCharacterActionId, DirectorCharacterPoseId } from '@/types/director'
import { GlbCharacterModel } from '@/pages/canvas/director/components/character/glb-character-model'
import type { DirectorCharacterModelOption } from '@/pages/canvas/director/model-library/character-models'

type LibraryCharacterModelProps = {
  actionId: DirectorCharacterActionId
  color: string
  model: DirectorCharacterModelOption
  poseControls?: Record<string, number>
  poseId: DirectorCharacterPoseId
}

export function LibraryCharacterModel({
  actionId,
  color,
  model,
  poseControls,
  poseId,
}: LibraryCharacterModelProps) {
  return (
    <GlbCharacterModel
      actionId={actionId}
      color={color}
      model={model}
      poseControls={poseControls}
      poseId={poseId}
    />
  )
}
