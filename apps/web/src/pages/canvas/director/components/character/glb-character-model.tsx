import { useLoader } from '@react-three/fiber'
import type { AnimationClip, Group } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

import type { DirectorCharacterActionId, DirectorCharacterPoseId } from '@/types/director'
import { useCharacterModelRuntime } from '@/pages/canvas/director/hooks/use-character-model-runtime'
import type { DirectorCharacterModelOption } from '@/pages/canvas/director/model-library/character-models'

type LoadedCharacter = {
  animations: AnimationClip[]
  scene: Group
}

type GlbCharacterModelProps = {
  actionId: DirectorCharacterActionId
  color: string
  model: DirectorCharacterModelOption
  poseControls?: Record<string, number>
  poseId: DirectorCharacterPoseId
}

export function GlbCharacterModel({
  actionId,
  color,
  model,
  poseControls,
  poseId,
}: GlbCharacterModelProps) {
  const gltf = useLoader(GLTFLoader, model.url as string) as LoadedCharacter
  const scene = useCharacterModelRuntime({
    actionId,
    animations: gltf.animations,
    color,
    model,
    poseControls,
    poseId,
    source: gltf.scene,
  })

  return <primitive object={scene} />
}
