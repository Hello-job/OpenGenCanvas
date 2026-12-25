import { Grid } from '@react-three/drei'
function DirectorSceneGrid({ panorama }: { panorama: boolean }) {
  return (
    <group position={[0, 0.008, 0]}>
      <Grid
        args={[80, 80]}
        cellSize={1}
        sectionSize={5}
        cellColor={panorama ? '#757575' : '#393939'}
        sectionColor={panorama ? '#888888' : '#454545'}
        cellThickness={0.65}
        sectionThickness={0.7}
        fadeDistance={35}
        fadeStrength={1.5}
      />
      {!panorama && (
        <>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[65, 0.009]} />
            <meshBasicMaterial color="#493037" toneMapped={false} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[0.009, 65]} />
            <meshBasicMaterial color="#424537" toneMapped={false} />
          </mesh>
        </>
      )}
    </group>
  )
}
function DirectorSceneGround({ panoramaUrl }: { panoramaUrl?: string }) {
  return (
    <mesh receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[80, 80]} />
      {panoramaUrl ? (
        <shadowMaterial opacity={0.3} depthWrite={false} />
      ) : (
        <meshBasicMaterial
          color="#101010"
          toneMapped={false}
          polygonOffset
          polygonOffsetFactor={1}
          polygonOffsetUnits={1}
        />
      )}
    </mesh>
  )
}

export function DirectorStageGround({
  ground,
  grid,
  plan,
  panoramaUrl,
}: {
  ground: boolean
  grid: boolean
  plan: boolean
  panoramaUrl?: string
}) {
  return (
    <>
      {ground && <DirectorSceneGround panoramaUrl={panoramaUrl} />}
      {grid &&
        (plan ? (
          <Grid
            position={[0, 0.008, 0]}
            args={[140, 140]}
            cellSize={1}
            sectionSize={4}
            cellColor="#424242"
            sectionColor="#494949"
            cellThickness={0.65}
            sectionThickness={0.85}
            fadeDistance={200}
            fadeStrength={1.5}
          />
        ) : (
          <DirectorSceneGrid panorama={!!panoramaUrl} />
        ))}
    </>
  )
}
