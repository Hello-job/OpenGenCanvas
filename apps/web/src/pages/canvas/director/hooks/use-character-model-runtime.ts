import { getDirectorExportSampleTime } from '@/pages/canvas/director/store/director-session'
import { useFrame } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import {
  AnimationMixer,
  LoopRepeat,
  type AnimationAction,
  type AnimationClip,
  type Group,
} from 'three'

import type { DirectorCharacterActionId, DirectorCharacterPoseId } from '@/types/director'
import { getCharacterActionClipName } from '@/pages/canvas/director/model-library/character-actions'
import type { DirectorCharacterModelOption } from '@/pages/canvas/director/model-library/character-models'
import {
  applyCharacterPose,
  captureCharacterPoseRest,
} from '@/pages/canvas/director/utils/character-pose'
import {
  cloneMannequinScene,
  disposeMannequinMaterials,
  normalizeCharacterScene,
  tintMannequinScene,
} from '@/pages/canvas/director/utils/mannequin-model'

type CharacterModelRuntimeOptions = {
  actionId: DirectorCharacterActionId
  animations: AnimationClip[]
  color: string
  model: DirectorCharacterModelOption
  poseControls?: Record<string, number>
  poseId: DirectorCharacterPoseId
  source: Group
}

export function useCharacterModelRuntime({
  actionId,
  animations,
  color,
  model,
  poseControls,
  poseId,
  source,
}: CharacterModelRuntimeOptions) {
  const scene = useMemo(() => cloneMannequinScene(source), [source])
  const mixer = useMemo(() => new AnimationMixer(scene), [scene])
  const activeAction = useRef<AnimationAction | null>(null)
  const editorTime = useRef<number | null>(null)
  const clipName = getCharacterActionClipName(model.id, actionId)
  const resolvedPoseId = actionId === 'wave-cycle' ? 'wave' : poseId

  useFrame((_, delta) => {
    const sampleTime = getDirectorExportSampleTime()
    if (sampleTime !== undefined) {
      editorTime.current ??= mixer.time
      activeAction.current?.stopFading()
      mixer.setTime(sampleTime)
    } else if (editorTime.current !== null) {
      mixer.setTime(editorTime.current)
      editorTime.current = null
    } else {
      mixer.update(delta)
    }
  })

  useLayoutEffect(() => {
    tintMannequinScene(scene, color)
    captureCharacterPoseRest(scene, model.rig)
    if (!clipName) {
      applyCharacterPose(scene, model.rig, resolvedPoseId, poseControls)
    }
    normalizeCharacterScene(scene)
  }, [clipName, color, model.rig, poseControls, resolvedPoseId, scene])

  useEffect(() => {
    if (!clipName) {
      mixer.stopAllAction()
      applyCharacterPose(scene, model.rig, resolvedPoseId, poseControls)
      normalizeCharacterScene(scene)
      return
    }
    const clip = animations.find((item) => item.name === clipName)
    if (!clip) return
    mixer.stopAllAction()
    const action = mixer.clipAction(clip, scene)
    activeAction.current = action
    action.reset().setLoop(LoopRepeat, Infinity).fadeIn(0.15).play()
    return () => {
      activeAction.current = null
      action.stop()
      mixer.uncacheAction(clip, scene)
    }
  }, [animations, clipName, mixer, model.rig, poseControls, resolvedPoseId, scene])

  useEffect(
    () => () => {
      mixer.stopAllAction()
      mixer.uncacheRoot(scene)
      disposeMannequinMaterials(scene)
    },
    [mixer, scene],
  )

  return scene
}
