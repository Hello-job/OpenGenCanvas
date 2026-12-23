import { Grid } from '@react-three/drei'

export function DirectorStageGround({
  ground,
  grid,
  plan = false,
}: {
  ground: boolean
  grid: boolean
  plan?: boolean
}) {
  return (
    <>
      {ground && (
        <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[160, 160]} />
          <meshStandardMaterial color="#101010" roughness={0.92} />
        </mesh>
      )}
      {grid && (
        <Grid
          position={[0, 0.008, 0]}
          args={[140, 140]}
          cellSize={plan ? 1 : 0.5}
          sectionSize={plan ? 4 : 2}
          cellColor="#424242"
          sectionColor="#494949"
          cellThickness={0.65}
          sectionThickness={0.85}
          fadeDistance={plan ? 200 : 42}
          fadeStrength={1.5}
        />
      )}
    </>
  )
}
