import { DirectorTransformFields } from '@/pages/canvas/director/components/scene/transform-fields'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@opengencanvas/ui/components/ui/beui/select'
import type { DirectorDeskProject, DirectorSceneObject } from '@/types/director'
import { DirectorCameraPreview } from '@/pages/canvas/director/components/camera/camera-preview'
import { VectorInput } from '@/pages/canvas/director/components/vector-input'
import { getDirectorCameraLookAtRotation } from '@/pages/canvas/director/presets/camera-presets'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import {
  getDirectorObjectLookAtPosition,
  getDirectorSceneCameraLookAtPosition,
} from '@/pages/canvas/director/utils/camera-look-at'

type DirectorCameraInspectorProps = {
  cameraObject: DirectorSceneObject
  project: DirectorDeskProject
}

export function DirectorCameraInspector({ cameraObject, project }: DirectorCameraInspectorProps) {
  const updateObject = useDirectorDeskSessionStore((state) => state.updateObject)
  const lookAtTargets = project.objects.filter(
    (object) =>
      object.id !== cameraObject.id && object.kind !== 'camera' && object.visible !== false,
  )
  const selectedLookAtTarget = lookAtTargets.find(
    (object) => object.id === cameraObject.lookAtTargetId,
  )
  const cameraLookAtPosition = getDirectorSceneCameraLookAtPosition(cameraObject, project.objects)

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <div className="flex items-center justify-between text-contrast/62">
          <span>镜头画面</span>
          <span className="tabular-nums">FOV {Math.round(cameraObject.fov ?? 50)}°</span>
        </div>
        <DirectorCameraPreview cameraObject={cameraObject} project={project} />
      </div>
      <DirectorTransformFields object={cameraObject} />
      <div className="space-y-2">
        <span className="block">注视目标</span>
        <Select
          value={selectedLookAtTarget?.id ?? 'manual'}
          onValueChange={(targetId) => {
            if (targetId === 'manual') {
              updateObject(cameraObject.id, {
                lookAtTargetId: undefined,
                lookAtPosition: cameraLookAtPosition,
                rotation: getDirectorCameraLookAtRotation(
                  cameraObject.position,
                  cameraLookAtPosition,
                  cameraObject.rotation[2],
                ),
              })
              return
            }

            const target = lookAtTargets.find((object) => object.id === targetId)
            if (!target) return
            const lookAtPosition = getDirectorObjectLookAtPosition(target)
            updateObject(cameraObject.id, {
              lookAtTargetId: target.id,
              lookAtPosition: undefined,
              rotation: getDirectorCameraLookAtRotation(
                cameraObject.position,
                lookAtPosition,
                cameraObject.rotation[2],
              ),
            })
          }}
        >
          <SelectTrigger aria-label="选择相机注视目标">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="manual">手动坐标</SelectItem>
            {lookAtTargets.map((target) => (
              <SelectItem key={target.id} value={target.id}>
                {target.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {!selectedLookAtTarget ? (
          <div className="space-y-2 pt-1">
            <span className="block">注视坐标</span>
            <VectorInput
              value={cameraLookAtPosition}
              onChange={(lookAtPosition) =>
                updateObject(cameraObject.id, {
                  lookAtTargetId: undefined,
                  lookAtPosition,
                  rotation: getDirectorCameraLookAtRotation(
                    cameraObject.position,
                    lookAtPosition,
                    cameraObject.rotation[2],
                  ),
                })
              }
            />
          </div>
        ) : null}
      </div>
    </div>
  )
}
