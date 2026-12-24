import { DirectorAnimatedCamera } from '@/pages/canvas/director/components/camera/animated-camera'
import { DirectorStageGround } from '@/pages/canvas/director/components/scene/stage-ground'
import { rendererFov } from '@/pages/canvas/director/rendering/renderer'
import { Canvas, useThree } from '@react-three/fiber'
import { Suspense, useEffect, useMemo } from 'react'

import type { DirectorDeskProject, DirectorSceneObject, DirectorVector3 } from '@/types/director'
import { DirectorPlaybackController } from '@/pages/canvas/director/components/viewport/playback-controller'
import { DirectorSceneLighting } from '@/pages/canvas/director/components/scene/lighting'
import { PanoramaBackground } from '@/pages/canvas/director/components/scene/panorama-background'
import { DirectorSceneObjectView } from '@/pages/canvas/director/components/scene/scene-object'
import { getDirectorAspectRatioValue } from '@/pages/canvas/director/utils/aspect-ratio'
import { getDirectorSceneCameraLookAtPosition } from '@/pages/canvas/director/utils/camera-look-at'

type DirectorCameraPreviewProps = {
  cameraObject: DirectorSceneObject
  project: DirectorDeskProject
}

function PreviewCameraController({
  cameraObject,
  lookAtPosition,
}: {
  cameraObject: DirectorSceneObject
  lookAtPosition: DirectorVector3
}) {
  const camera = useThree((state) => state.camera)
  const invalidate = useThree((state) => state.invalidate)

  useEffect(() => {
    camera.position.set(...cameraObject.position)
    camera.lookAt(...lookAtPosition)
    camera.rotation.set(
      camera.rotation.x,
      camera.rotation.y,
      cameraObject.rotation[2],
      camera.rotation.order,
    )
    rendererFov(camera, cameraObject.fov ?? 50)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    invalidate()
  }, [camera, cameraObject, invalidate, lookAtPosition])

  return null
}

export function DirectorCameraPreview({ cameraObject, project }: DirectorCameraPreviewProps) {
  const scene = project.scene
  const aspectRatio = getDirectorAspectRatioValue(project.aspectRatio ?? 'auto') ?? 16 / 9
  const lookAtPosition = useMemo(
    () => getDirectorSceneCameraLookAtPosition(cameraObject, project.objects),
    [cameraObject, project.objects],
  )

  return (
    <div
      className="rounded-ui-lg pointer-events-none relative w-full overflow-hidden border border-border bg-black"
      style={{ aspectRatio }}
      aria-label={`${cameraObject.name} 镜头预览`}
    >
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
          <DirectorStageGround ground={scene.groundVisible} grid={scene.gridVisible} />
          {project.objects.map((object) =>
            object.kind === 'camera' ? null : (
              <DirectorSceneObjectView
                key={object.id}
                object={object}
                selected={false}
                labelsVisible={scene.labelsVisible}
                poseEditing={false}
                transformMode="translate"
              />
            ),
          )}
        </group>
        <PreviewCameraController cameraObject={cameraObject} lookAtPosition={lookAtPosition} />
        <DirectorPlaybackController key={cameraObject.id} preview />
        <DirectorAnimatedCamera previewCameraId={cameraObject.id} />
      </Canvas>
      <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/35 to-transparent" />
    </div>
  )
}
