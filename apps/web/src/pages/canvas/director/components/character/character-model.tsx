import type {
  DirectorCharacterActionId,
  DirectorCharacterBodyType,
  DirectorCharacterModelId,
  DirectorCharacterPoseId,
} from '@/types/director'
import { CharacterModelBoundary } from '@/pages/canvas/director/components/character/character-model-boundary'
import { LibraryCharacterModel } from '@/pages/canvas/director/components/character/library-character-model'
import { Ue4MannequinModel } from '@/pages/canvas/director/components/character/ue4-mannequin-model'
import { getDirectorCharacterModel } from '@/pages/canvas/director/model-library/character-models'
import { ProceduralMannequin } from '@/pages/canvas/director/components/character/procedural-mannequin'

type DirectorCharacterModelProps = {
  actionId: DirectorCharacterActionId | undefined
  bodyType: DirectorCharacterBodyType | undefined
  color: string
  modelId: DirectorCharacterModelId | undefined
  onPoseControlsChange: (patch: Record<string, number>) => void
  poseControls: Record<string, number> | undefined
  poseEditing: boolean
  poseId: DirectorCharacterPoseId | undefined
}

export function DirectorCharacterModel({
  actionId = 'none',
  bodyType = 'mannequin',
  color,
  modelId,
  onPoseControlsChange,
  poseControls,
  poseEditing,
  poseId = 'standing',
}: DirectorCharacterModelProps) {
  const model = getDirectorCharacterModel(modelId)
  const fallback = (
    <ProceduralMannequin
      actionId={actionId}
      bodyType={bodyType}
      color={color}
      poseControls={poseControls}
      poseId={poseId}
    />
  )

  if (model.rig === 'procedural') {
    return fallback
  }

  if (model.id === 'ue4-mannequin') {
    return (
      <CharacterModelBoundary key={model.id} fallback={fallback}>
        <Ue4MannequinModel
          actionId={actionId}
          bodyType={bodyType}
          color={color}
          onPoseControlsChange={onPoseControlsChange}
          poseControls={poseControls}
          poseEditing={poseEditing}
          poseId={poseId}
        />
      </CharacterModelBoundary>
    )
  }

  return (
    <CharacterModelBoundary key={model.id} fallback={fallback}>
      <LibraryCharacterModel
        actionId={actionId}
        color={color}
        model={model}
        poseControls={poseControls}
        poseId={poseId}
      />
    </CharacterModelBoundary>
  )
}
