import { useFrame, useLoader } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'

import type {
  LightPositionRef,
  LightSphereViewMode,
} from '@/pages/canvas/editor/image/lighting/types'
import { getPhotoPlaneSize } from '@/pages/canvas/editor/image/lighting/utils/photo-plane-size'
import {
  photoPlaneFragment,
  photoPlaneVertex,
} from '@/pages/canvas/editor/image/lighting/utils/shaders'

type PhotoPlaneProps = {
  lightRef: LightPositionRef
  imageUrl: string
  viewMode?: LightSphereViewMode
}

export default function PhotoPlane({ lightRef, imageUrl, viewMode = 'front' }: PhotoPlaneProps) {
  const loaded = useLoader(THREE.TextureLoader, imageUrl)
  const texture = useMemo(() => {
    const copy = loaded.clone()
    copy.colorSpace = THREE.SRGBColorSpace
    copy.anisotropy = 8
    copy.needsUpdate = true
    return copy
  }, [loaded])
  const material = useRef<THREE.ShaderMaterial>(null)
  useEffect(() => () => texture.dispose(), [texture])
  const image = texture.image as HTMLImageElement
  const planeSize = getPhotoPlaneSize(
    image.naturalWidth || image.width,
    image.naturalHeight || image.height,
  )
  const uniforms = useMemo(
    () => ({
      uMap: { value: texture },
      uLight: { value: new THREE.Vector3(0, 0, 2.45) },
    }),
    [texture],
  )

  useFrame(() => {
    if (material.current) material.current.uniforms.uLight.value.copy(lightRef.current)
  })

  return (
    <group
      position={[0, 0.02, -0.02]}
      rotation={viewMode === 'perspective' ? [0, -0.08, 0] : [0, -0.08, 0]}
    >
      <mesh castShadow receiveShadow>
        <planeGeometry args={[planeSize.width, planeSize.height, 96, 96]} />
        <shaderMaterial
          ref={material}
          side={THREE.DoubleSide}
          uniforms={uniforms}
          vertexShader={photoPlaneVertex}
          fragmentShader={photoPlaneFragment}
        />
      </mesh>
      <mesh position={[0, 0, -0.018]}>
        <boxGeometry args={[planeSize.width + 0.04, planeSize.height + 0.04, 0.035]} />
        <meshStandardMaterial color="#111111" roughness={0.7} metalness={0.05} />
      </mesh>
    </group>
  )
}
