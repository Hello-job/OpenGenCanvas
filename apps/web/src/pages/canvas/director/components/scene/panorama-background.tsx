import { rendererTexture } from '@/pages/canvas/director/rendering/renderer'
import { useLoader } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { BackSide, MeshBasicMaterial, TextureLoader } from 'three'

type PanoramaBackgroundProps = {
  flat?: boolean
  url: string
  radius: number
  rotation: number
}

export function PanoramaBackground({ url, radius, rotation, flat }: PanoramaBackgroundProps) {
  const texture = useLoader(TextureLoader, url)
  rendererTexture(texture)
  const material = useMemo(() => new MeshBasicMaterial({ map: texture, side: BackSide }), [texture])
  useEffect(
    () => () => {
      material.dispose()
      texture.dispose()
      useLoader.clear(TextureLoader, url)
    },
    [material, texture, url],
  )

  if (flat) return <primitive object={texture} attach="background" />
  return (
    <mesh rotation={[0, rotation, 0]}>
      <sphereGeometry args={[radius, 48, 32]} />
      <primitive object={material} attach="material" />
    </mesh>
  )
}
