import type { OrbitControls } from '@react-three/drei'
import { RotateCcw } from 'lucide-react'
import { useEffect, type ComponentRef, type RefObject } from 'react'
import { Euler, OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'

import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  DEFAULT_DIRECTOR_VIEW_SNAPSHOT,
  DIRECTOR_VIEW_TARGET,
} from '@/pages/canvas/director/presets/camera-presets'
import { getDirectorObjectLookAtPosition } from '@/pages/canvas/director/utils/camera-look-at'
import { isDirectorShortcutTarget } from '@/pages/canvas/director/utils/pilot-input'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

export type DirectorOrbitControls = ComponentRef<typeof OrbitControls>

const movementKeys = new Map<string, [number, number]>([
  ['w', [0, 1]],
  ['arrowup', [0, 1]],
  ['s', [0, -1]],
  ['arrowdown', [0, -1]],
  ['a', [-1, 0]],
  ['arrowleft', [-1, 0]],
  ['d', [1, 0]],
  ['arrowright', [1, 0]],
])

function moveViewport(orbit: DirectorOrbitControls, [right, forward]: [number, number]) {
  const camera = orbit.object
  const plan = camera instanceof OrthographicCamera
  const span = plan
    ? (camera.top - camera.bottom) / camera.zoom
    : camera.position.distanceTo(orbit.target)
  const offset = new Vector3(right, plan ? forward : 0, plan ? 0 : -forward)
    .applyQuaternion(camera.quaternion)
    .multiplyScalar(span * 0.035)
  camera.position.add(offset)
  orbit.target.add(offset)
  orbit.update()
}

function resetView(orbit: DirectorOrbitControls | null) {
  if (!orbit) return
  const camera = orbit.object
  if (camera instanceof OrthographicCamera) {
    camera.position.set(0, 24, 0)
    camera.zoom = Math.max(1, (camera.top - camera.bottom) / 4)
    orbit.target.set(0, 0, 0)
  } else if (camera instanceof PerspectiveCamera) {
    camera.position.fromArray(DEFAULT_DIRECTOR_VIEW_SNAPSHOT.position)
    camera.fov = DEFAULT_DIRECTOR_VIEW_SNAPSHOT.fov
    orbit.target.fromArray(DIRECTOR_VIEW_TARGET)
  }
  camera.updateProjectionMatrix()
  orbit.update()
}

export function DirectorViewportNavigation({
  controls,
}: {
  controls: RefObject<DirectorOrbitControls | null>
}) {
  const viewMode = useDirectorDeskSessionStore((s) => s.viewMode)
  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (!isDirectorShortcutTarget(event) || event.altKey) return
      const state = useDirectorDeskSessionStore.getState()
      if (
        !state.project ||
        state.videoExporting ||
        state.motionPlaying ||
        state.cameraPathDraft ||
        state.characterPathDraft ||
        state.viewMode === 'camera'
      )
        return
      const key = event.key.toLowerCase()
      const selected = state.project.objects.find((item) => item.id === state.selectedObjectId)
      const movement = movementKeys.get(key)
      if (event.ctrlKey || event.metaKey) {
        if (key !== 'd' || event.shiftKey || !selected || !state.editable) return
        if (!event.repeat) state.duplicateObject(selected.id)
      } else if (
        movement &&
        controls.current?.enabled &&
        !state.selectedObjectId &&
        !state.selectedCrowdId &&
        !state.selectedCameraPathId &&
        !state.selectedCharacterPathId
      ) {
        // Focused widgets own their arrow keys (e.g. the timeline and preview monitor).
        if (
          key.startsWith('arrow') &&
          event.target instanceof Element &&
          event.target.closest('button, [tabindex="0"], [role="slider"]')
        )
          return
        moveViewport(controls.current, movement)
        if (key === 'w') state.setTransformMode('translate')
      } else if (key === 'q') {
        resetView(controls.current)
      } else if (key === 'f' && selected && controls.current) {
        const orbit = controls.current
        const scene = state.project.scene
        const center = new Vector3(...getDirectorObjectLookAtPosition(selected))
          .multiplyScalar(scene.scale)
          .applyEuler(new Euler(...scene.rotation))
          .add(new Vector3(...scene.position))
        const offset = orbit.object.position.clone().sub(orbit.target).normalize()
        const distance = Math.max(2, ...selected.scale) * 2.3
        orbit.target.copy(center)
        orbit.object.position.copy(center).addScaledVector(offset, distance)
        if (orbit.object instanceof OrthographicCamera) {
          orbit.object.zoom = Math.max(1, (orbit.object.top - orbit.object.bottom) / distance)
          orbit.object.updateProjectionMatrix()
        }
        orbit.update()
      } else if (key === 'h' && selected && state.editable) {
        if (!event.repeat) state.updateObject(selected.id, { visible: selected.visible === false })
      } else if (key === 'w' || key === 'e' || key === 'r') {
        state.setTransformMode(key === 'w' ? 'translate' : key === 'e' ? 'rotate' : 'scale')
      } else return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('keydown', handleKey, true)
    return () => window.removeEventListener('keydown', handleKey, true)
  }, [controls])

  if (viewMode === 'camera') return null
  return (
    <div className="pointer-events-none absolute bottom-4 left-2 z-20 flex w-24 flex-col gap-1.5 sm:left-[66px] sm:group-has-data-[director-resource-panel]/stage:left-[376px]">
      {viewMode !== 'plan' && (
        <div className="flex h-[94px] items-end justify-center rounded-xl border border-white/10 bg-black/15 pb-1 text-sm text-white/65">
          FOV {DEFAULT_DIRECTOR_VIEW_SNAPSHOT.fov}°
        </div>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => resetView(controls.current)}
        className="pointer-events-auto h-9 rounded-xl border border-white/10 bg-[#191919] px-1 text-sm text-white/80"
        title="重置视角（Q）"
      >
        <RotateCcw className="size-3.5" />
        重置视角
      </Button>
    </div>
  )
}
