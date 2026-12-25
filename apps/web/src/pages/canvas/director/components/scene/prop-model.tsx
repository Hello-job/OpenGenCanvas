import { Suspense } from 'react'
import { GlbPropModel } from './glb-prop-model'
import { CharacterModelBoundary as DirectorModelBoundary } from '../character/character-model-boundary'
import type { DirectorPropModelId } from '@/types/director'
import { getDirectorPropModel } from '@/pages/canvas/director/model-library/prop-models'

type DirectorPropModelProps = {
  color: string
  modelId?: DirectorPropModelId
  legacy?: boolean
}

function DirectorPropGeometry({ color, modelId = 'cube', legacy = true }: DirectorPropModelProps) {
  const material = (
    <meshStandardMaterial
      color={color}
      roughness={legacy ? 0.72 : 0.7}
      metalness={legacy ? 0 : 0.05}
    />
  )

  if (modelId === 'cone' || modelId === 'capsule') {
    return (
      <mesh castShadow receiveShadow>
        {modelId === 'cone' ? (
          <coneGeometry args={[0.55, 1.1, 32]} />
        ) : (
          <capsuleGeometry args={[0.35, 0.8, 8, 20]} />
        )}
        {material}
      </mesh>
    )
  }

  if (modelId === 'sphere') {
    return (
      <mesh castShadow receiveShadow>
        <sphereGeometry args={legacy ? [0.8, 28, 18] : [0.55, 32, 16]} />
        {material}
      </mesh>
    )
  }

  if (modelId === 'cylinder') {
    return (
      <mesh castShadow receiveShadow>
        <cylinderGeometry args={legacy ? [0.7, 0.7, 1.6, 24] : [0.55, 0.55, 1, 32]} />
        {material}
      </mesh>
    )
  }

  if (modelId === 'chair') {
    return (
      <group>
        <mesh castShadow receiveShadow position={[0, 1.05, 0]}>
          <boxGeometry args={[1.4, 0.18, 1.35]} />
          {material}
        </mesh>
        <mesh castShadow receiveShadow position={[0, 1.72, 0.58]}>
          <boxGeometry args={[1.4, 1.2, 0.18]} />
          {material}
        </mesh>
        {[
          [-0.55, 0.5, -0.5],
          [0.55, 0.5, -0.5],
          [-0.55, 0.5, 0.5],
          [0.55, 0.5, 0.5],
        ].map((position) => (
          <mesh
            key={position.join('-')}
            castShadow
            receiveShadow
            position={position as [number, number, number]}
          >
            <boxGeometry args={[0.15, 1, 0.15]} />
            {material}
          </mesh>
        ))}
      </group>
    )
  }

  if (modelId === 'table') {
    return (
      <group>
        <mesh castShadow receiveShadow position={[0, 1.4, 0]}>
          <boxGeometry args={[2.6, 0.2, 1.5]} />
          {material}
        </mesh>
        {[
          [-1.05, 0.68, -0.55],
          [1.05, 0.68, -0.55],
          [-1.05, 0.68, 0.55],
          [1.05, 0.68, 0.55],
        ].map((position) => (
          <mesh
            key={position.join('-')}
            castShadow
            receiveShadow
            position={position as [number, number, number]}
          >
            <boxGeometry args={[0.18, 1.36, 0.18]} />
            {material}
          </mesh>
        ))}
      </group>
    )
  }

  if (modelId === 'sofa') {
    return (
      <group position-y={legacy ? 0 : -0.17}>
        <mesh castShadow receiveShadow position={[0, 0.42, 0]}>
          <boxGeometry args={[2.8, 0.5, 1.25]} />
          {material}
        </mesh>
        <mesh castShadow receiveShadow position={[0, 0.78, -0.08]}>
          <boxGeometry args={[2.35, 0.22, 0.92]} />
          <meshStandardMaterial color={color} roughness={0.9} />
        </mesh>
        <mesh castShadow receiveShadow position={[0, 1.35, 0.48]}>
          <boxGeometry args={[2.8, 1.2, 0.28]} />
          {material}
        </mesh>
        {[-1.3, 1.3].map((x) => (
          <mesh key={x} castShadow receiveShadow position={[x, 0.94, 0]}>
            <boxGeometry args={[0.3, 0.72, 1.2]} />
            {material}
          </mesh>
        ))}
      </group>
    )
  }

  if (modelId === 'crate') {
    return (
      <group position-y={legacy ? 0 : 0.04}>
        <mesh castShadow receiveShadow position={[0, 0.55, 0]}>
          <boxGeometry args={[1.6, 1.1, 1.3]} />
          {material}
        </mesh>
        {[-0.7, 0.7].flatMap((x) =>
          [-0.55, 0.55].map((z) => (
            <mesh key={`${x}-${z}`} castShadow position={[x, 0.55, z]}>
              <boxGeometry args={[0.12, 1.18, 0.12]} />
              <meshStandardMaterial color={legacy ? '#5b351d' : color} roughness={0.86} />
            </mesh>
          )),
        )}
      </group>
    )
  }

  if (modelId === 'floor-lamp') {
    return (
      <group>
        <mesh castShadow receiveShadow position={[0, 0.08, 0]}>
          <cylinderGeometry args={[0.45, 0.55, 0.16, 24]} />
          <meshStandardMaterial color={legacy ? '#33343a' : color} roughness={0.62} />
        </mesh>
        <mesh castShadow position={[0, 1.15, 0]}>
          <cylinderGeometry args={[0.045, 0.045, 2.15, 16]} />
          <meshStandardMaterial
            color={legacy ? '#555861' : color}
            metalness={legacy ? 0.55 : 0.05}
          />
        </mesh>
        <mesh castShadow position={[0, 2.25, 0]}>
          <coneGeometry args={[0.58, 0.75, 24, 1, true]} />
          <meshStandardMaterial color={color} roughness={0.65} />
        </mesh>
        <pointLight color={color} intensity={0.8} position={[0, 2.1, 0]} />
      </group>
    )
  }

  return (
    <mesh castShadow receiveShadow>
      <boxGeometry args={legacy ? [1.5, 1.5, 1.5] : [1, 1, 1]} />
      {material}
    </mesh>
  )
}

export function DirectorPropModel({
  color,
  modelId = 'cube',
  legacy = true,
}: DirectorPropModelProps) {
  const model = getDirectorPropModel(modelId)
  if (model.glbUrl) {
    const extent = model.spawnY || 0.25
    const placeholder = (
      <mesh>
        <boxGeometry args={[extent, extent * 2, extent]} />
        <meshBasicMaterial color={color} wireframe />
      </mesh>
    )
    return (
      <DirectorModelBoundary key={model.id} fallback={placeholder}>
        <Suspense fallback={placeholder}>
          <GlbPropModel model={model} color={color} />
        </Suspense>
      </DirectorModelBoundary>
    )
  }
  let visualScale = model.visualScale ?? 1
  if (legacy) visualScale = model.category === 'shapes' ? 0.64 : 1

  // Earlier OpenGenCanvas projects offset centered geometry to keep it grounded.
  const y =
    legacy && model.category === 'shapes' ? -(modelId === 'cube' ? 0.75 : 0.8) * (1 - 0.64) : 0
  return (
    <group position={[0, y, 0]} scale={visualScale}>
      <DirectorPropGeometry color={color} modelId={model.id} legacy={legacy} />
    </group>
  )
}
