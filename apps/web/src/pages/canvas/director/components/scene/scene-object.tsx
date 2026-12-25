import {
  getDirectorSceneCameraRotation,
  getDirectorCameraTransformPatch,
} from '../../utils/camera-transform'
import { sampleDirectorObject } from '@/pages/canvas/director/utils/property-animation'
import { DirectorLabel } from '@/pages/canvas/director/components/label'
import { TransformControls, type TransformControlsProps } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { Suspense, useMemo, useRef, useState } from 'react'
import { Vector3, type Group } from 'three'

import type { DirectorSceneObject, DirectorTransformMode } from '@/types/director'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { DEFAULT_DIRECTOR_CHARACTER_COLOR } from '@/pages/canvas/director/utils/character-colors'
import { getGroundedLabelY } from '@/pages/canvas/director/procedural-character/body-types'
import { getUe4GroundedLabelY } from '@/pages/canvas/director/utils/ue4-mannequin-rig'
import { CameraRig } from '@/pages/canvas/director/components/camera/camera-rig'
import { DirectorCharacterModel } from '@/pages/canvas/director/components/character/character-model'
import { DirectorPropModel } from '@/pages/canvas/director/components/scene/prop-model'
import { DirectorGeneratedModel } from '@/pages/canvas/director/components/scene/generated-model'
import {
  normalizeCharacterMotionPath,
  sampleCharacterRoute,
} from '@/pages/canvas/director/utils/character-route'
import { getDirectorTimelineDuration } from '@/pages/canvas/director/utils/camera-motion-timeline'
import {
  getDirectorCharacterMotionProgress,
  getDirectorCharacterMotionRange,
} from '@/pages/canvas/director/utils/character-motion-timeline'

type DirectorSceneObjectProps = {
  object: DirectorSceneObject
  selectable?: boolean
  selected: boolean
  labelsVisible: boolean
  poseEditing: boolean
  transformMode: DirectorTransformMode
}

function getObjectLabelY(object: DirectorSceneObject) {
  if (object.kind !== 'character') return 0.55
  return object.characterModelId === 'procedural'
    ? getGroundedLabelY(object.characterBodyType)
    : getUe4GroundedLabelY(object.characterBodyType) - 0.11
}

export function DirectorSceneObjectView({
  object,
  selectable = false,
  selected,
  labelsVisible,
  poseEditing,
  transformMode,
}: DirectorSceneObjectProps) {
  const objectRef = useRef<Group>(null!)
  const transformObject = objectRef as unknown as TransformControlsProps['object']
  const setSelectedObjectId = useDirectorDeskSessionStore((state) => state.setSelectedObjectId)
  const selectCharacterCrowd = useDirectorDeskSessionStore((state) => state.selectCharacterCrowd)
  const updateObject = useDirectorDeskSessionStore((state) => state.updateObject)
  const motionPath = useMemo(
    () =>
      object.kind === 'character' ? normalizeCharacterMotionPath(object.motionPath, object) : null,
    [object],
  )
  const [runtimeActionId, setRuntimeActionId] = useState(object.characterActionId ?? 'none')
  const runtimeActionRef = useRef(runtimeActionId)
  const cameraRigPosition = useRef(new Vector3())

  useFrame(({ camera }) => {
    const target = objectRef.current
    if (!target) return
    const state = useDirectorDeskSessionStore.getState()
    if (object.animation && state.project) {
      const sample = sampleDirectorObject(
        object,
        state.motionProgress * getDirectorTimelineDuration(state.project),
      )
      target.position.fromArray(sample.position)
      target.rotation.fromArray(sample.rotation)
      target.scale.fromArray(sample.scale)
    }
    if (object.kind === 'camera') {
      target.getWorldPosition(cameraRigPosition.current)
      // A rig created at the director view must not occlude that view from inside its body.
      target.visible =
        object.visible !== false &&
        cameraRigPosition.current.distanceTo(camera.position) > Math.max(1, ...object.scale)
      return
    }
    if (object.kind !== 'character' || !motionPath) return
    const fallbackDuration = state.project?.timelineDuration ?? 6
    const timelineDuration = state.project
      ? getDirectorTimelineDuration(state.project)
      : fallbackDuration
    const timelineTime = state.motionProgress * timelineDuration
    const range = getDirectorCharacterMotionRange(motionPath, fallbackDuration)
    const sample = sampleCharacterRoute(
      motionPath,
      getDirectorCharacterMotionProgress(motionPath, timelineTime, fallbackDuration),
      range.duration,
    )
    if (sample) {
      for (const [i, axis] of (['X', 'Y', 'Z'] as const).entries()) {
        const coordinate = (['x', 'y', 'z'] as const)[i]
        if (!object.animation?.[`position${axis}`]) target.position[coordinate] = sample.position[i]
        if (!object.animation?.[`rotation${axis}`]) target.rotation[coordinate] = sample.rotation[i]
      }
    }
    const nextAction = sample?.actionId ?? object.characterActionId ?? 'none'
    if (runtimeActionRef.current !== nextAction) {
      runtimeActionRef.current = nextAction
      setRuntimeActionId(nextAction)
    }
  }, -0.5)

  const cameraObjects = useDirectorDeskSessionStore((s) =>
    object.kind === 'camera' ? s.project?.objects : undefined,
  )
  const rotation = cameraObjects
    ? getDirectorSceneCameraRotation(object, cameraObjects)
    : object.rotation
  const commitTransform = () => {
    const target = objectRef.current
    if (!target) return
    const transform: Pick<DirectorSceneObject, 'position' | 'rotation' | 'scale'> = {
      position: target.position.toArray(),
      rotation: [target.rotation.x, target.rotation.y, target.rotation.z],
      scale: target.scale.toArray(),
    }
    updateObject(
      object.id,
      object.kind === 'camera'
        ? getDirectorCameraTransformPatch(transformMode, transform)
        : transform,
    )
  }

  const content = (
    <group
      ref={objectRef}
      // Three traverses invisible groups during picking unless raycast stops at the group.
      raycast={() => objectRef.current?.visible !== false}
      name={`director-object-${object.id}`}
      visible={object.visible !== false}
      position={object.position}
      rotation={[...rotation, object.kind === 'camera' ? 'YXZ' : 'XYZ']}
      scale={object.scale}
      userData={{ directorObjectId: object.id }}
      onClick={(event) => {
        if (!selectable) return
        event.stopPropagation()
        if (object.crowdId) {
          selectCharacterCrowd(object.crowdId)
        } else {
          setSelectedObjectId(object.id)
        }
      }}
      onDoubleClick={(event) => {
        if (!selectable) return
        event.stopPropagation()
        setSelectedObjectId(object.id)
      }}
    >
      {object.kind === 'camera' ? (
        <CameraRig color={object.color ?? '#60a5fa'} />
      ) : object.kind === 'character' ? (
        <Suspense fallback={null}>
          <DirectorCharacterModel
            actionId={runtimeActionId}
            bodyType={object.characterBodyType}
            color={object.color ?? DEFAULT_DIRECTOR_CHARACTER_COLOR}
            modelId={object.characterModelId}
            onPoseControlsChange={(patch) =>
              updateObject(object.id, {
                characterActionId: 'none',
                characterPoseControls: {
                  ...object.characterPoseControls,
                  ...patch,
                },
              })
            }
            poseControls={object.characterPoseControls}
            poseEditing={poseEditing}
            poseId={object.characterPoseId}
          />
        </Suspense>
      ) : object.kind === 'model' ? (
        <Suspense fallback={null}>
          <DirectorGeneratedModel object={object} labelsVisible={labelsVisible} />
        </Suspense>
      ) : (
        <DirectorPropModel
          color={object.color ?? '#f59e0b'}
          modelId={object.propModelId}
          legacy={object.propModelVersion !== 2}
        />
      )}
      {labelsVisible && object.kind !== 'model' ? (
        <DirectorLabel position={[0, getObjectLabelY(object), 0]} center>
          <span className="pointer-events-none rounded bg-black/65 px-1.5 py-0.5 text-sm whitespace-nowrap text-white/82">
            {object.name}
          </span>
        </DirectorLabel>
      ) : null}
    </group>
  )

  return (
    <>
      {content}
      {selected && !poseEditing && object.visible !== false && !motionPath?.keyframes.length ? (
        <TransformControls
          mode={transformMode}
          object={transformObject}
          onObjectChange={commitTransform}
        />
      ) : null}
    </>
  )
}
