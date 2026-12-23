import { Canvas } from '@react-three/fiber'
import { Suspense, useEffect, useRef } from 'react'

import { BEAM_CONFIG, SPHERE_RADIUS } from '@/pages/canvas/editor/image/lighting/constants'
import type {
  LightSphereConfig,
  LightSphereProps,
} from '@/pages/canvas/editor/image/lighting/types'
import LightSphereScene from './light-sphere-scene'

export default function LightSphere({
  imageUrl,
  color = BEAM_CONFIG.color,
  spread = BEAM_CONFIG.spread,
  intensity = BEAM_CONFIG.intensity,
  glowRadius = BEAM_CONFIG.glowRadius,
  glowIntensity = BEAM_CONFIG.glowIntensity,
  baseLineOpacity = BEAM_CONFIG.baseLineOpacity,
  sphereRadius = SPHERE_RADIUS,
  viewMode = 'front',
  targetPosition,
  onLightMove,
  onLightSettle,
  className = '',
  style,
}: LightSphereProps) {
  const configRef = useRef<LightSphereConfig>({
    color,
    spread,
    intensity,
    glowRadius,
    glowIntensity,
    baseLineOpacity,
    sphereRadius,
  })
  const targetPosRef = useRef(targetPosition)

  useEffect(() => {
    configRef.current = {
      color,
      spread,
      intensity,
      glowRadius,
      glowIntensity,
      baseLineOpacity,
      sphereRadius,
    }
  }, [baseLineOpacity, color, glowIntensity, glowRadius, intensity, sphereRadius, spread])

  useEffect(() => {
    targetPosRef.current = targetPosition
  }, [targetPosition])

  if (!imageUrl) return null

  return (
    <div className={className} style={{ width: '100%', height: '100%', ...style }}>
      <Canvas
        camera={{ position: [0, 0.12, 8.65], fov: 34 }}
        gl={{
          antialias: true,
          // 纹理加载期间透出父面板底色，避免空场景显示为黑色圆形。
          alpha: true,
          powerPreference: 'high-performance',
        }}
        dpr={[1, 1.5]}
      >
        <Suspense fallback={null}>
          <LightSphereScene
            configRef={configRef}
            targetPosRef={targetPosRef}
            imageUrl={imageUrl}
            viewMode={viewMode}
            onLightMove={onLightMove}
            onLightSettle={onLightSettle}
          />
        </Suspense>
      </Canvas>
    </div>
  )
}
