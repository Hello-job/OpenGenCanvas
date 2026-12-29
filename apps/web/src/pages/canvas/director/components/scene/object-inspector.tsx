import { DirectorTransformFields } from '@/pages/canvas/director/components/scene/transform-fields'
import { Input } from '@opengencanvas/ui/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@opengencanvas/ui/components/ui/beui/select'
import type { DirectorCharacterModelId, DirectorCharacterPoseId } from '@/types/director'
import { DirectorCameraInspector } from '@/pages/canvas/director/components/camera/camera-inspector'
import { DirectorCameraShotGallery } from '@/pages/canvas/director/components/camera/camera-shot-gallery'
import {
  directorCharacterPoses,
  directorSelectableCharacterModels,
  getDirectorCharacterModel,
} from '@/pages/canvas/director/model-library/character-models'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { DEFAULT_DIRECTOR_CHARACTER_COLOR } from '@/pages/canvas/director/utils/character-colors'

type DirectorObjectInspectorProps = {
  onSendCameraShotToCanvas: (shotId: string) => Promise<boolean>
}

export function DirectorObjectInspector({
  onSendCameraShotToCanvas,
}: DirectorObjectInspectorProps) {
  const project = useDirectorDeskSessionStore((state) => state.project)
  const selectedObjectId = useDirectorDeskSessionStore((state) => state.selectedObjectId)
  const updateObject = useDirectorDeskSessionStore((state) => state.updateObject)
  const selectedObject = project?.objects.find((object) => object.id === selectedObjectId)

  if (!project || !selectedObject) return null
  const selectedModel = getDirectorCharacterModel(selectedObject.characterModelId)
  return (
    <section className="space-y-4 px-4 py-4">
      {selectedObject.kind === 'character' ? (
        <div className="space-y-4 rounded-lg border border-line bg-contrast/[0.025] p-3">
          <label className="block space-y-2">
            <span>人物模型</span>
            <Select
              value={selectedModel.id}
              onValueChange={(characterModelId) =>
                updateObject(selectedObject.id, {
                  characterModelId: characterModelId as DirectorCharacterModelId,
                })
              }
            >
              <SelectTrigger aria-label="人物模型">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {directorSelectableCharacterModels.map((model) => (
                  <SelectItem key={model.id} value={model.id}>
                    {model.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="block text-sm text-contrast/38 light:text-muted-foreground">
              {selectedModel.description}
            </span>
          </label>
          <label className="block space-y-2">
            <span>基础姿势</span>
            <Select
              value={selectedObject.characterPoseId ?? 'standing'}
              onValueChange={(characterPoseId) =>
                updateObject(selectedObject.id, {
                  characterPoseId: characterPoseId as DirectorCharacterPoseId,
                })
              }
            >
              <SelectTrigger aria-label="人物基础姿势">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {directorCharacterPoses.map((pose) => (
                  <SelectItem key={pose.id} value={pose.id}>
                    {pose.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="block space-y-2">
            <span>人物颜色</span>
            <div className="flex gap-2">
              <Input
                type="color"
                aria-label="人物颜色"
                className="w-10 p-1"
                value={selectedObject.color ?? DEFAULT_DIRECTOR_CHARACTER_COLOR}
                onChange={(event) =>
                  updateObject(selectedObject.id, {
                    color: event.currentTarget.value,
                  })
                }
              />
              <Input
                aria-label="人物颜色代码"
                value={selectedObject.color ?? DEFAULT_DIRECTOR_CHARACTER_COLOR}
                onChange={(event) =>
                  updateObject(selectedObject.id, {
                    color: event.currentTarget.value,
                  })
                }
              />
            </div>
          </label>
        </div>
      ) : null}
      {selectedObject.kind === 'camera' ? (
        <DirectorCameraInspector cameraObject={selectedObject} project={project} />
      ) : null}
      {selectedObject.kind === 'cube' || selectedObject.kind === 'model' ? (
        <label className="block space-y-2">
          <span>对象颜色</span>
          <div className="flex gap-2">
            <Input
              type="color"
              aria-label="对象颜色"
              className="w-10 p-1"
              value={selectedObject.color ?? '#f59e0b'}
              onChange={(event) =>
                updateObject(selectedObject.id, {
                  color: event.currentTarget.value,
                })
              }
            />
            <Input
              aria-label="对象颜色代码"
              value={selectedObject.color ?? '#f59e0b'}
              onChange={(event) =>
                updateObject(selectedObject.id, {
                  color: event.currentTarget.value,
                })
              }
            />
          </div>
        </label>
      ) : null}
      {selectedObject.kind !== 'camera' && <DirectorTransformFields object={selectedObject} />}
      {selectedObject.kind === 'camera' ? (
        <DirectorCameraShotGallery
          cameraId={selectedObject.id}
          onSendToCanvas={onSendCameraShotToCanvas}
        />
      ) : null}
    </section>
  )
}
