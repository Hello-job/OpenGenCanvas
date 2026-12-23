import { use, useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { AnimationMixer } from 'three'
import { DirectorLabel } from '@/pages/canvas/director/components/label'
import {
  loadDirectorModel,
  createDirectorModelInstance,
} from '@/pages/canvas/director/model-library/generated-model'
import {
  useDirectorDeskSessionStore,
  getDirectorExportSampleTime,
} from '@/pages/canvas/director/store/director-session'
import type { DirectorSceneObject } from '@/types/director'

export function DirectorGeneratedModel({
  object,
  labelsVisible = false,
}: {
  object: DirectorSceneObject
  labelsVisible?: boolean
}) {
  const asset = use(loadDirectorModel(object))
  const instance = useMemo(
    () => createDirectorModelInstance(asset.scene, object.color),
    [asset.scene, object.color],
  )
  const mixer = useMemo(() => new AnimationMixer(instance.root), [instance.root])
  useEffect(() => {
    asset.animations.forEach((clip) => mixer.clipAction(clip).play())
    return () => {
      mixer.stopAllAction()
      mixer.uncacheRoot(instance.root)
      instance.dispose()
    }
  }, [asset.animations, mixer, instance])
  useFrame(() => {
    const state = useDirectorDeskSessionStore.getState()
    mixer.setTime(
      getDirectorExportSampleTime() ??
        state.motionProgress * (state.project?.timelineDuration ?? 6),
    )
  })
  const { min, max } = instance.bounds
  return (
    <>
      <primitive object={instance.root} dispose={null} />
      {labelsVisible && !instance.bounds.isEmpty() && (
        <DirectorLabel position={[(min.x + max.x) / 2, max.y + 0.2, (min.z + max.z) / 2]}>
          {object.name}
        </DirectorLabel>
      )}
    </>
  )
}
