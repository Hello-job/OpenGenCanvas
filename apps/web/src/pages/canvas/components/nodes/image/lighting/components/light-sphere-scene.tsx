import { useFrame, useThree } from '@react-three/fiber'
import { Suspense, useMemo, useRef, type MutableRefObject } from 'react'
import * as THREE from 'three'

import { SPHERE_RADIUS, TARGET } from '@/pages/canvas/editor/image/lighting/constants'
import { useLightDrag } from '../hooks/use-light-drag'
import type {
  LightSphereConfigRef,
  LightSphereViewMode,
  Vector3Like,
} from '@/pages/canvas/editor/image/lighting/types'
import {
  closestSnap,
  generateSnapPoints,
  sphericalPoint,
} from '@/pages/canvas/editor/image/lighting/utils/geometry'
import Beam from './beam'
import GlassSphere from './glass-sphere'
import LightHandle from './light-handle'
import PhotoPlane from './photo-plane'

type SnapAnimation = {
  from: THREE.Vector3
  to: THREE.Vector3
  elapsed: number
  duration: number
}

type LightSphereSceneProps = {
  configRef: LightSphereConfigRef
  targetPosRef: MutableRefObject<Vector3Like | null | undefined>
  imageUrl: string
  viewMode: LightSphereViewMode
  onLightMove?: (position: Vector3Like) => void
  onLightSettle?: (position: Vector3Like) => void
}

export default function LightSphereScene({
  configRef,
  targetPosRef,
  imageUrl,
  viewMode,
  onLightMove,
  onLightSettle,
}: LightSphereSceneProps) {
  const sphereRadius = SPHERE_RADIUS
  const lightRef = useRef(sphericalPoint(-45, 146, sphereRadius))
  const snapAnimation = useRef<SnapAnimation | null>(null)
  const lastTargetPos = useRef<Vector3Like | null | undefined>(null)
  const spotTarget = useRef<THREE.Object3D>(null)
  const spotLight = useRef<THREE.SpotLight>(null)
  const { camera } = useThree()
  const reducedMotion = useRef(window.matchMedia('(prefers-reduced-motion: reduce)').matches)

  const snapPoints = useMemo(() => generateSnapPoints(sphereRadius), [sphereRadius])

  const settleLight = () => {
    const target = closestSnap(lightRef.current, snapPoints)
    if (lightRef.current.distanceTo(target) < 0.002) {
      const point = lightRef.current
      onLightSettle?.({ x: point.x, y: point.y, z: point.z })
      return
    }

    snapAnimation.current = {
      from: lightRef.current.clone(),
      to: target,
      elapsed: 0,
      duration: 0.42,
    }
  }

  const dragHandlers = useLightDrag(lightRef, settleLight, sphereRadius)

  useFrame((_, delta) => {
    const desiredCameraPosition =
      viewMode === 'perspective'
        ? new THREE.Vector3(6.1, 1.2, 6.1)
        : new THREE.Vector3(0, 0.12, 8.65)

    camera.position.lerp(desiredCameraPosition, reducedMotion.current ? 1 : 0.12)
    camera.lookAt(0, viewMode === 'perspective' ? 0.2 : 0.05, 0)

    if (spotLight.current) {
      spotLight.current.position.copy(lightRef.current)
      if (spotTarget.current) spotLight.current.target = spotTarget.current
    }

    const targetPosition = targetPosRef.current
    if (targetPosition && targetPosition !== lastTargetPos.current) {
      lastTargetPos.current = targetPosition
      const nextTarget = new THREE.Vector3(targetPosition.x, targetPosition.y, targetPosition.z)
      snapAnimation.current = {
        from: lightRef.current.clone(),
        to: nextTarget,
        elapsed: 0,
        duration: 0.5,
      }
    }

    if (onLightMove) {
      const point = lightRef.current
      onLightMove({ x: point.x, y: point.y, z: point.z })
    }

    const animation = snapAnimation.current
    if (!animation) return

    animation.elapsed += delta
    const progress = reducedMotion.current ? 1 : Math.min(animation.elapsed / animation.duration, 1)
    const eased = 1 - Math.pow(1 - progress, 3)
    lightRef.current.copy(animation.from.clone().lerp(animation.to, eased))

    if (progress >= 1) {
      lightRef.current.copy(animation.to)
      snapAnimation.current = null
      onLightSettle?.({
        x: animation.to.x,
        y: animation.to.y,
        z: animation.to.z,
      })
    }
  })

  return (
    <>
      <fog attach="fog" args={['#20201f', 4.7, 8.5]} />
      <ambientLight intensity={0.42} />
      <directionalLight position={[1.8, 2.5, 2.2]} intensity={0.42} />
      <spotLight
        ref={spotLight}
        color="#ffffff"
        intensity={24}
        angle={0.3}
        penumbra={0.75}
        distance={6}
      />
      <object3D ref={spotTarget} position={TARGET} />

      <GlassSphere lightRef={lightRef} configRef={configRef} dragHandlers={dragHandlers} />
      <Beam lightRef={lightRef} configRef={configRef} />
      <LightHandle lightRef={lightRef} configRef={configRef} dragHandlers={dragHandlers} />
      <Suspense fallback={null}>
        <PhotoPlane lightRef={lightRef} imageUrl={imageUrl} viewMode={viewMode} />
      </Suspense>
    </>
  )
}
