import { DirectorAnimatedCamera } from '@/pages/canvas/director/components/camera/animated-camera'
import { DirectorStageGround } from '@/pages/canvas/director/components/scene/stage-ground'
import { GizmoHelper, GizmoViewport, OrbitControls } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import {
  Suspense,
  useRef,
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  type CSSProperties,
} from 'react'
import { MOUSE, TOUCH, PCFShadowMap, type Camera, type OrthographicCamera } from 'three'
import { DirectorSceneLighting } from '@/pages/canvas/director/components/scene/lighting'

import { DirectorSceneObjectView } from '@/pages/canvas/director/components/scene/scene-object'
import { DirectorCharacterRoute } from '@/pages/canvas/director/components/character/character-route'
import { getDirectorTimelineDuration } from '@/pages/canvas/director/utils/camera-motion-timeline'
import { DirectorViewSnapshotController } from '@/pages/canvas/director/components/viewport/director-view-snapshot-controller'
import { PanoramaBackground } from '@/pages/canvas/director/components/scene/panorama-background'
import { PilotController } from '@/pages/canvas/director/components/viewport/pilot-controller'
import { DirectorPlaybackController } from '@/pages/canvas/director/components/viewport/playback-controller'
import { SceneCameraController } from '@/pages/canvas/director/components/camera/scene-camera-controller'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { DirectorCameraPathView } from '@/pages/canvas/director/components/camera-motion/path-view'
import { DirectorCameraPathDrawLayer } from '@/pages/canvas/director/components/camera-motion/draw-layer'
import { DirectorCameraPathDrawOverlay } from '@/pages/canvas/director/components/camera-motion/draw-overlay'
import { DirectorCharacterCrowdTransform } from '@/pages/canvas/director/components/character/character-crowd'
import { DirectorAspectRatioFrame } from '@/pages/canvas/director/components/export/aspect-ratio-frame'
import { getDirectorAspectRatioValue } from '@/pages/canvas/director/utils/aspect-ratio'
import { DirectorCharacterPathDrawLayer } from '@/pages/canvas/director/components/character-motion/draw-layer'
import { DirectorCharacterPathDrawOverlay } from '@/pages/canvas/director/components/character-motion/draw-overlay'
import { DEFAULT_FRAME_SCALE, getDirectorFrame } from '../../utils/camera-framing'
import { DirectorCameraFrameTools } from '../camera/camera-frame-tools'
import { CameraViewActions } from '../camera/camera-view-actions'

import {
  DirectorExportCamera,
  DirectorPlanCamera,
} from '@/pages/canvas/director/components/camera/viewport-cameras'
import {
  DirectorViewportNavigation,
  type DirectorOrbitControls,
} from '@/pages/canvas/director/components/viewport/viewport-navigation'
import {
  DEFAULT_DIRECTOR_VIEW_SNAPSHOT,
  DIRECTOR_VIEW_TARGET,
} from '@/pages/canvas/director/presets/camera-presets'

export function DirectorViewport({
  cameraLayout = false,
  interactive = true,
  showTrajectories = false,
  resourcesOpen = false,
}: {
  cameraLayout?: boolean
  interactive?: boolean
  showTrajectories?: boolean
  resourcesOpen?: boolean
}) {
  const orbitRef = useRef<DirectorOrbitControls>(null)
  const [baseCamera, setBaseCamera] = useState<Camera>()
  const [planCamera, setPlanCamera] = useState<OrthographicCamera | null>(null)
  const [compact, setCompact] = useState(false)
  useEffect(() => {
    const media = window.matchMedia('(max-width: 639px)')
    const update = () => setCompact(media.matches)
    update()
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  const viewportRef = useRef<HTMLDivElement>(null)
  const videoFrame = useDirectorDeskSessionStore((state) =>
    state.videoExporting ? state.videoFrame : null,
  )
  const [size, setSize] = useState({ width: 1, height: 1 })
  const draft = useDirectorDeskSessionStore((s) => s.cameraViewDraft)
  const editable = useDirectorDeskSessionStore((state) => state.editable)
  const project = useDirectorDeskSessionStore((state) => state.project)
  const selectedObjectId = useDirectorDeskSessionStore((state) => state.selectedObjectId)
  const selectedCrowdId = useDirectorDeskSessionStore((state) => state.selectedCrowdId)
  const setSelectedObjectId = useDirectorDeskSessionStore((state) => state.setSelectedObjectId)
  const viewMode = useDirectorDeskSessionStore((state) => state.viewMode)
  const transformMode = useDirectorDeskSessionStore((state) => state.transformMode)
  const selectedCameraPathId = useDirectorDeskSessionStore((state) => state.selectedCameraPathId)
  const selectedCharacterPathId = useDirectorDeskSessionStore(
    (state) => state.selectedCharacterPathId,
  )
  const motionPlaying = useDirectorDeskSessionStore((state) => state.motionPlaying)
  const cameraPathDraft = useDirectorDeskSessionStore((state) => state.cameraPathDraft)
  const characterPathDraft = useDirectorDeskSessionStore((state) => state.characterPathDraft)
  const videoExporting = useDirectorDeskSessionStore((state) => state.videoExporting)
  const characterInspectorTab = useDirectorDeskSessionStore((state) => state.characterInspectorTab)
  const cameraPathPickerOpen = useDirectorDeskSessionStore((state) => state.cameraPathPickerOpen)

  const hasProject = !!project
  useLayoutEffect(() => {
    const host = viewportRef.current
    if (!host) return
    const update = () => {
      const { clientWidth: width, clientHeight: height } = host
      if (width && height)
        setSize((prev) =>
          prev.width === width && prev.height === height ? prev : { width, height },
        )
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(host)
    return () => observer.disconnect()
  }, [hasProject, cameraLayout])
  const savedCamera =
    project?.objects.find((o) => o.id === project.activeCameraId && o.kind === 'camera') ?? null
  const framing = viewMode === 'camera' && !videoExporting
  const cameraObject = useMemo(
    () => (savedCamera && framing && draft ? { ...savedCamera, ...draft } : savedCamera),
    [savedCamera, framing, draft],
  )
  if (!project) return null
  const workingView = viewMode !== 'camera' && !videoExporting
  const viewportTool =
    selectedObjectId ||
    selectedCrowdId ||
    selectedCameraPathId ||
    selectedCharacterPathId ||
    cameraPathDraft ||
    characterPathDraft
      ? null
      : transformMode
  const panViewport = viewMode === 'plan' || viewportTool === 'translate'
  const leftDrag = viewportTool === 'scale' ? MOUSE.DOLLY : panViewport ? MOUSE.PAN : MOUSE.ROTATE
  const scene = project.scene
  const selectedCharacter = project.objects.find(
    (object) =>
      object.id === selectedCharacterPathId &&
      object.kind === 'character' &&
      object.visible !== false,
  )
  const selectedCrowd = selectedCrowdId
    ? project.objects.filter((object) => object.crowdId === selectedCrowdId)
    : []
  const selectedCameraPath = project.cameraPaths?.find((path) => path.id === selectedCameraPathId)
  const selectedAspectRatio = project.aspectRatio ?? 'auto'
  const numericAspectRatio = getDirectorAspectRatioValue(selectedAspectRatio)
  const frame = getDirectorFrame(size.width, size.height, numericAspectRatio, cameraObject?.framing)
  const exportScale = videoFrame
    ? Math.min(1, size.width / videoFrame.width, size.height / videoFrame.height)
    : 1
  return (
    <div
      ref={viewportRef}
      data-director-viewport="true"
      className="relative flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden bg-canvas"
      style={
        {
          containerType: 'size',
          marginTop: cameraLayout ? 'var(--camera-header)' : undefined,
          '--frame-left': frame.x + 'px',
          '--frame-top': frame.y + 'px',
          '--frame-width': frame.width + 'px',
          '--frame-height': frame.height + 'px',
        } as CSSProperties
      }
    >
      <div
        data-director-output-frame="true"
        className="relative isolate size-full shrink-0 overflow-hidden bg-black"
        style={
          videoFrame
            ? {
                width: videoFrame.width,
                height: videoFrame.height,
                transform: `scale(${exportScale})`,
              }
            : videoExporting
              ? { width: frame.width, height: frame.height }
              : undefined
        }
      >
        <Canvas
          resize={{ offsetSize: true, debounce: { resize: 0, scroll: 0 } }}
          dpr={
            videoExporting
              ? 1
              : framing
                ? Math.min(window.devicePixelRatio || 1, 2) / DEFAULT_FRAME_SCALE
                : [1, 1.5]
          }
          shadows={{ type: PCFShadowMap }}
          camera={{
            position: DEFAULT_DIRECTOR_VIEW_SNAPSHOT.position,
            fov: DEFAULT_DIRECTOR_VIEW_SNAPSHOT.fov,
            near: 0.05,
            far: 300,
          }}
          gl={{ antialias: true, preserveDrawingBuffer: true }}
          onCreated={(state) => setBaseCamera(state.camera)}
          onPointerMissed={() => {
            if (workingView) setSelectedObjectId(null)
          }}
        >
          {!scene.panoramaUrl ? <color attach="background" args={[scene.backgroundColor]} /> : null}
          {viewMode === 'plan' && !videoExporting && (
            <DirectorPlanCamera onCamera={setPlanCamera} />
          )}
          {videoFrame && <DirectorExportCamera frame={videoFrame} />}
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
              plan={viewMode === 'plan'}
              ground={scene.groundVisible}
              panoramaUrl={scene.panoramaUrl}
              grid={scene.gridVisible}
            />
            {project.objects.map((object) =>
              object.kind === 'camera' &&
              (!workingView ||
                (viewMode === 'director' &&
                  !scene.cameraRigsVisible &&
                  selectedObjectId !== object.id)) ? null : (
                <DirectorSceneObjectView
                  key={object.id}
                  object={object}
                  selectable={workingView && editable}
                  selected={
                    workingView && editable && !selectedCrowdId && object.id === selectedObjectId
                  }
                  labelsVisible={scene.labelsVisible && workingView}
                  poseEditing={
                    characterInspectorTab === 'pose' &&
                    viewMode === 'director' &&
                    !selectedCrowdId &&
                    !selectedCameraPathId &&
                    !selectedCharacterPathId &&
                    !cameraPathPickerOpen &&
                    !cameraPathDraft &&
                    !characterPathDraft &&
                    !motionPlaying &&
                    !videoExporting &&
                    object.id === selectedObjectId &&
                    object.kind === 'character' &&
                    object.visible !== false
                  }
                  transformMode={transformMode}
                />
              ),
            )}
            {selectedCrowdId && selectedCrowd.length > 0 && workingView ? (
              <DirectorCharacterCrowdTransform crowdId={selectedCrowdId} objects={selectedCrowd} />
            ) : null}
            {workingView &&
              !characterPathDraft &&
              project.objects
                .filter(
                  (object) =>
                    object.kind === 'character' &&
                    object.visible !== false &&
                    object.motionPath?.keyframes.length &&
                    (showTrajectories || (!selectedCrowdId && object.id === selectedCharacter?.id)),
                )
                .map((character) => (
                  <DirectorCharacterRoute
                    key={character.id}
                    character={character}
                    handles={!selectedCrowdId && character.id === selectedCharacter?.id}
                    duration={getDirectorTimelineDuration(project) || project.timelineDuration || 6}
                    transformMode={transformMode}
                  />
                ))}
            {workingView &&
              !motionPlaying &&
              !cameraPathDraft &&
              project.cameraPaths
                ?.filter((path) => showTrajectories || path.id === selectedCameraPath?.id)
                .map((path) => (
                  <DirectorCameraPathView
                    key={path.id}
                    path={path}
                    handles={path.id === selectedCameraPath?.id}
                  />
                ))}
            {workingView && <DirectorCameraPathDrawLayer />}
            {workingView && <DirectorCharacterPathDrawLayer />}
          </group>
          <DirectorPlaybackController />
          <DirectorViewSnapshotController />
          <SceneCameraController
            viewMode={viewMode}
            cameraObject={cameraObject}
            orbitRef={orbitRef}
            project={project}
            exporting={!!videoFrame}
            motionPlaying={motionPlaying}
          />
          <PilotController
            active={
              interactive &&
              editable &&
              viewMode === 'camera' &&
              !motionPlaying &&
              !cameraPathDraft &&
              !characterPathDraft &&
              !videoExporting
            }
            cameraObject={cameraObject}
          />
          <OrbitControls
            ref={orbitRef}
            camera={viewMode === 'plan' ? (planCamera ?? baseCamera) : baseCamera}
            makeDefault
            enabled={interactive && workingView && !motionPlaying}
            enableRotate={viewMode !== 'plan'}
            target={viewMode === 'plan' ? [0, 0, 0] : DIRECTOR_VIEW_TARGET}
            mouseButtons={{
              LEFT: leftDrag,
              MIDDLE: MOUSE.PAN,
              RIGHT: MOUSE.PAN,
            }}
            touches={{ ONE: panViewport ? TOUCH.PAN : TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN }}
            minDistance={0.4}
            maxDistance={120}
            minZoom={1}
            maxZoom={600}
          />
          {workingView && viewMode === 'director' && interactive && (
            <GizmoHelper
              alignment="bottom-left"
              margin={[compact ? 56 : resourcesOpen ? 424 : 114, 120]}
            >
              <GizmoViewport
                scale={27}
                axisColors={['#d9535c', '#7bb365', '#698cda']}
                labelColor="white"
              />
            </GizmoHelper>
          )}
          <DirectorAnimatedCamera />
        </Canvas>
      </div>
      {interactive && !videoExporting && <DirectorViewportNavigation controls={orbitRef} />}
      {workingView ? <DirectorCameraPathDrawOverlay /> : null}
      {workingView ? <DirectorCharacterPathDrawOverlay /> : null}
      {framing && cameraObject && (
        <>
          <DirectorCameraFrameTools camera={cameraObject} project={project} />
          <DirectorAspectRatioFrame camera={cameraObject} />
          <CameraViewActions />
        </>
      )}
    </div>
  )
}
