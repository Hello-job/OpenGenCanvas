import { DirectorCharacterInspector } from '@/pages/canvas/director/components/character/character-inspector'
import { DirectorObjectInspector } from '@/pages/canvas/director/components/scene/object-inspector'
import { DirectorSceneInspector } from '@/pages/canvas/director/components/scene/scene-inspector'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { DirectorCameraPathPicker } from '@/pages/canvas/director/components/camera-motion/path-picker'
import { DirectorCameraPathInspector } from '@/pages/canvas/director/components/camera-motion/path-inspector'

type DirectorInspectorProps = {
  onSendCameraShotToCanvas: (shotId: string) => Promise<boolean>
}

export function DirectorInspector({ onSendCameraShotToCanvas }: DirectorInspectorProps) {
  const project = useDirectorDeskSessionStore((state) => state.project)
  const selectedObjectId = useDirectorDeskSessionStore((state) => state.selectedObjectId)
  const selectedCameraPathId = useDirectorDeskSessionStore((state) => state.selectedCameraPathId)
  const pathPickerOpen = useDirectorDeskSessionStore((state) => state.cameraPathPickerOpen)
  const selectedObject = project?.objects.find((object) => object.id === selectedObjectId)
  const selectedPath = project?.cameraPaths?.find((path) => path.id === selectedCameraPathId)
  const title = pathPickerOpen
    ? '添加路径'
    : selectedPath
      ? '运镜路径'
      : selectedObject?.kind === 'character'
        ? '角色'
        : selectedObject?.kind === 'camera'
          ? '机位'
          : selectedObject?.kind === 'cube'
            ? '道具'
            : selectedObject?.kind === 'model'
              ? '模型'
              : '3D场景'

  return (
    <aside className="min-h-0 w-full flex-1 overflow-y-auto rounded-2xl bg-panel text-sm text-contrast/72">
      <div className="border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-contrast">{title}</h2>
        {selectedPath && !pathPickerOpen ? (
          <p className="mt-0.5 text-sm text-contrast/35 light:text-muted-foreground">
            {selectedPath.name}
          </p>
        ) : selectedObject && !pathPickerOpen ? (
          <p className="mt-0.5 text-sm text-contrast/35 light:text-muted-foreground">
            {selectedObject.name}
          </p>
        ) : null}
      </div>
      {pathPickerOpen ? (
        <DirectorCameraPathPicker />
      ) : selectedPath ? (
        <DirectorCameraPathInspector path={selectedPath} />
      ) : selectedObject?.kind === 'character' ? (
        <DirectorCharacterInspector key={selectedObject.id} character={selectedObject} />
      ) : selectedObject ? (
        <DirectorObjectInspector onSendCameraShotToCanvas={onSendCameraShotToCanvas} />
      ) : (
        <DirectorSceneInspector />
      )}
    </aside>
  )
}
