export function DirectorSceneLighting() {
  return (
    <>
      <ambientLight intensity={0.35} />
      <hemisphereLight args={['#dce8f5', '#615447', 1.3]} />
      <directionalLight
        castShadow
        position={[7, 12, 5]}
        intensity={2.3}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-25}
        shadow-camera-right={25}
        shadow-camera-top={25}
        shadow-camera-bottom={-25}
        shadow-camera-near={0.5}
        shadow-camera-far={80}
        shadow-radius={3}
        shadow-bias={-0.0001}
        shadow-normalBias={0.025}
      />
    </>
  )
}
