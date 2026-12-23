import assert from 'node:assert/strict'
import test from 'node:test'
import { buildScene } from '../src/build.mjs'

test('exports geometry, cameras and real animation in a binary glTF', async () => {
  const out = await buildScene(`
    const scene = new THREE.Scene()
    const box = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())
    box.name = 'box'; scene.add(box)
    const camera = new THREE.PerspectiveCamera(45, 16/9, .1, 100)
    camera.position.set(0, 2, 5); scene.add(camera)
    const track = new THREE.VectorKeyframeTrack('box.position', [0, 2], [0,0,0, 2,0,0])
    return { scene, animations: [new THREE.AnimationClip('move', 2, [track])] }
  `)
  const bytes = Buffer.from(out.glb, 'base64')
  assert.equal(bytes.readUInt32LE(0), 0x46546c67)
  const json = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString())
  assert.equal(json.animations.length, 1)
  assert.equal(json.cameras.length, 1)
  assert.equal(out.duration, 2)
  assert.equal(out.nodes.length, 2)
})

test('rejects unbounded code, empty output and invalid transforms', async () => {
  await assert.rejects(buildScene('while (true) {}'), /timed out/)
  await assert.rejects(buildScene('return { scene: new THREE.Scene() }'), /scene_empty/)
  await assert.rejects(
    buildScene(
      `const scene = new THREE.Scene(); const o = new THREE.Object3D(); o.position.x = NaN; scene.add(o); return {scene}`,
    ),
    /scene_transform_invalid/,
  )
})
