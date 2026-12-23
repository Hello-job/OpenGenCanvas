import { getDirectorExportSampleTime } from '@/pages/canvas/director/store/director-session'
import { useFrame, useLoader } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo } from 'react'
import type { Group } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

import type {
  DirectorCharacterActionId,
  DirectorCharacterBodyType,
  DirectorCharacterPoseId,
} from '@/types/director'
import { UE4_MANNEQUIN_MODEL_URL } from '@/pages/canvas/director/model-library/character-models'
import { sampleCharacterActionControls } from '@/pages/canvas/director/presets/action-presets'
import { getDirectorCharacterPose } from '@/pages/canvas/director/presets/pose-presets'
import {
  alignMannequinToGround,
  cloneMannequinScene,
  disposeMannequinMaterials,
  tintMannequinScene,
} from '@/pages/canvas/director/utils/mannequin-model'
import {
  applyUe4RestPoseAndRig,
  captureUe4RestPose,
} from '@/pages/canvas/director/utils/ue4-mannequin-pose'
import { getUe4ModelScale } from '@/pages/canvas/director/utils/ue4-mannequin-rig'
import { Ue4PoseEditor } from '@/pages/canvas/director/components/character/ue4-pose-editor'

type LoadedMannequin = {
  scene: Group
}

type Ue4MannequinModelProps = {
  actionId: DirectorCharacterActionId
  bodyType: DirectorCharacterBodyType
  color: string
  onPoseControlsChange: (patch: Record<string, number>) => void
  poseControls?: Record<string, number>
  poseEditing: boolean
  poseId: DirectorCharacterPoseId
}

export function Ue4MannequinModel({
  actionId,
  bodyType,
  color,
  onPoseControlsChange,
  poseControls,
  poseEditing,
  poseId,
}: Ue4MannequinModelProps) {
  const gltf = useLoader(GLTFLoader, UE4_MANNEQUIN_MODEL_URL) as LoadedMannequin
  const scene = useMemo(() => cloneMannequinScene(gltf.scene), [gltf.scene])
  const restPose = useMemo(() => captureUe4RestPose(scene), [scene])
  const modelScale = getUe4ModelScale(bodyType)
  const baseControls = useMemo(
    () => ({
      ...getDirectorCharacterPose(poseId)?.controls,
      ...poseControls,
    }),
    [poseControls, poseId],
  )

  useLayoutEffect(() => {
    tintMannequinScene(scene, color)
    applyUe4RestPoseAndRig(scene, {
      bodyType,
      controls: baseControls,
      restPose,
    })
    alignMannequinToGround(scene)
  }, [actionId, baseControls, bodyType, color, poseEditing, restPose, scene])

  useFrame(({ clock }) => {
    if (actionId === 'none' || poseEditing) return
    const controls = sampleCharacterActionControls(
      actionId,
      getDirectorExportSampleTime() ?? clock.elapsedTime,
      baseControls,
    )
    applyUe4RestPoseAndRig(scene, { bodyType, controls, restPose })
    scene.updateMatrixWorld(true)
  })

  useEffect(() => () => disposeMannequinMaterials(scene), [scene])

  return (
    <group name={`ue-retopology-mannequin-${bodyType}`} scale={modelScale}>
      <primitive object={scene} />
      {poseEditing ? (
        <Ue4PoseEditor
          bodyType={bodyType}
          onCommit={onPoseControlsChange}
          restPose={restPose}
          scene={scene}
        />
      ) : null}
    </group>
  )
}
