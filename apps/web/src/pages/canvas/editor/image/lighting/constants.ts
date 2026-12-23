import * as THREE from 'three'
import type { LightPositionKey, LightSphereConfig } from './types'

export const SPHERE_RADIUS = 2.45
export const TARGET = new THREE.Vector3(0, 0.05, 0)

export const BEAM_CONFIG: Omit<LightSphereConfig, 'sphereRadius'> = {
  color: '#ff2200',
  spread: 0.38,
  intensity: 0.72,
  glowRadius: 1.8,
  glowIntensity: 1.2,
  baseLineOpacity: 0.045,
}

export type LightPositionPreset = {
  key: LightPositionKey
  label: string
  lat: number
  lon: number
}

export const LIGHT_POSITION_PRESETS: LightPositionPreset[] = [
  { key: 'left', label: '左侧', lat: 0, lon: 170 },
  { key: 'top', label: '顶部', lat: 90, lon: 0 },
  { key: 'right', label: '右侧', lat: 0, lon: 10 },
  { key: 'front', label: '前方', lat: 0, lon: 90 },
  { key: 'bottom', label: '底部', lat: -90, lon: 0 },
  { key: 'back', label: '后方', lat: 0, lon: -90 },
]
