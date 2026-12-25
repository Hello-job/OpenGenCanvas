import { rendererFov } from '../../rendering/renderer'
import { DirectorAnimatedCamera } from '@/pages/canvas/director/components/camera/animated-camera'
import { DirectorStageGround } from '@/pages/canvas/director/components/scene/stage-ground'
import { applyCameraCrop, cameraCrop, cameraViewportRatio } from '../../utils/camera-framing'
import { getDirectorCameraWorldTransform } from '../../utils/camera-transform'
import { canvasMessages } from '@/i18n/messages/canvas'
import { useDirectorDeskSessionStore as session } from '../../store/director-session'
import { Canvas, useThree } from '@react-three/fiber'
import { Suspense, useLayoutEffect, useRef, useState } from 'react'

import type { DirectorDeskProject, DirectorSceneObject } from '@/types/director'
import { DirectorPlaybackController } from '@/pages/canvas/director/components/viewport/playback-controller'
import { DirectorSceneLighting } from '@/pages/canvas/director/components/scene/lighting'
import { PanoramaBackground } from '@/pages/canvas/director/components/scene/panorama-background'
import { DirectorSceneObjectView } from '@/pages/canvas/director/components/scene/scene-object'
import { getDirectorAspectRatioValue } from '@/pages/canvas/director/utils/aspect-ratio'

type DirectorCameraPreviewProps = {
  cameraObject: DirectorSceneObject
  project: DirectorDeskProject
}

function PreviewCameraController({
  cameraObject,
  project,
  viewportRatio,
}: DirectorCameraPreviewProps & { viewportRatio: number }) {
  const camera = useThree((s) => s.camera)
  const size = useThree((s) => s.size)
  useLayoutEffect(() => {
    if (!('fov' in camera)) return
    const transform = getDirectorCameraWorldTransform(cameraObject, project)
    camera.position.fromArray(transform.position)
    camera.rotation.set(...transform.rotation, 'YXZ')
    rendererFov(camera, transform.fov)
    applyCameraCrop(
      camera,
      cameraCrop(
        viewportRatio,
        getDirectorAspectRatioValue(project.aspectRatio ?? 'auto'),
        cameraObject.framing,
      ),
    )
    camera.updateMatrixWorld()
  }, [camera, cameraObject, project, viewportRatio, size])
  return null
}

export function DirectorCameraPreview({
  cameraObject,
  project,
  split = false,
}: DirectorCameraPreviewProps & { split?: boolean }) {
  const scene = project.scene
  const bounds = useRef<HTMLDivElement>(null)
  const [viewportRatio, setViewportRatio] = useState(0)
  useLayoutEffect(() => {
    const host = bounds.current!
    const stage = host.closest('[data-director-stage]')
    const header = stage?.querySelector('[data-director-stage-header]')
    const update = () => setViewportRatio(cameraViewportRatio(host))
    update()
    const observer = new ResizeObserver(update)
    observer.observe(stage ?? host)
    if (header) observer.observe(header)
    return () => observer.disconnect()
  }, [])
  const aspectRatio =
    getDirectorAspectRatioValue(project.aspectRatio ?? 'auto') ??
    cameraObject.framing?.aspect ??
    (viewportRatio || 16 / 9)
  return (
    <div
      ref={bounds}
      className="relative max-w-full overflow-hidden bg-black"
      style={{ aspectRatio, width: split ? `min(100%, calc(100cqh * ${aspectRatio}))` : '100%' }}
      aria-label={`${cameraObject.name} 镜头预览`}
    >
      {viewportRatio > 0 && (
        <Canvas
          frameloop="always"
          shadows
          dpr={[1, 1.5]}
          camera={{
            position: cameraObject.position,
            fov: cameraObject.fov ?? 50,
            near: 0.05,
            far: 300,
          }}
          gl={{ antialias: true }}
        >
          {!scene.panoramaUrl ? <color attach="background" args={[scene.backgroundColor]} /> : null}
          <DirectorSceneLighting />
          <Suspense fallback={null}>
            {scene.panoramaUrl ? (
              <PanoramaBackground
                flat={scene.flatBackground}
                url={scene.panoramaUrl}
                radius={scene.panoramaRadius}
                rotation={scene.panoramaRotation}
              />
            ) : null}
          </Suspense>
          <group scale={scene.scale} position={scene.position} rotation={scene.rotation}>
            <DirectorStageGround
              ground={scene.groundVisible}
              grid={scene.gridVisible}
              plan={false}
              panoramaUrl={scene.panoramaUrl}
            />
            {project.objects.map((object) =>
              object.kind === 'camera' ? null : (
                <DirectorSceneObjectView
                  key={object.id}
                  object={object}
                  selected={false}
                  labelsVisible={false}
                  poseEditing={false}
                  transformMode="translate"
                />
              ),
            )}
          </group>
          <PreviewCameraController
            cameraObject={cameraObject}
            project={project}
            viewportRatio={viewportRatio}
          />
          <DirectorPlaybackController key={cameraObject.id} preview />
          <DirectorAnimatedCamera previewCameraId={cameraObject.id} />
        </Canvas>
      )}
      <button
        type="button"
        className="absolute inset-0 size-full cursor-pointer bg-transparent focus-visible:ring-2 focus-visible:ring-inset"
        aria-label={canvasMessages.directorDesk.camera.enter(cameraObject.name)}
        title={canvasMessages.directorDesk.camera.enter(cameraObject.name)}
        onClick={() => {
          const desk = session.getState()
          if (desk.project?.activeCameraId !== cameraObject.id)
            desk.setActiveCamera(cameraObject.id, true)
          desk.setViewMode('camera')
        }}
      />
    </div>
  )
}
