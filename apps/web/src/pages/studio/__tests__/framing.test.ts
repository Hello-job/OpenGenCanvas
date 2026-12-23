import { expect, it } from 'vitest'
import * as THREE from 'three'
import {
  fitStudioBounds,
  frameTrackedSubject,
  isStudioBackdrop,
  studioFocusBounds,
  studioSceneFocusBounds,
} from '@/pages/studio/scene/framing'

it('frames visible content instead of sky, ocean, hidden objects and camera frustums', () => {
  const scene = new THREE.Group()
  const ship = new THREE.Mesh(new THREE.BoxGeometry(260, 40, 30))
  ship.position.set(20, 25, -10)
  const sky = new THREE.Mesh(new THREE.SphereGeometry(3000))
  sky.name = 'Sky'
  const ocean = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000))
  ocean.name = 'Ocean'
  const hidden = new THREE.Group()
  hidden.visible = false
  hidden.add(new THREE.Mesh(new THREE.BoxGeometry(10000, 10000, 10000)))
  scene.add(ship, sky, ocean, hidden, new THREE.PerspectiveCamera(50, 1, 0.1, 100000))
  expect(studioFocusBounds(scene)?.min.toArray()).toEqual([-110, 5, -25])
  expect(studioFocusBounds(scene)?.max.toArray()).toEqual([150, 45, 5])
  expect(studioFocusBounds(hidden.children[0])).toBeNull()
  expect(studioFocusBounds(sky)).toBeNull()
  ship.name = 'OceanLiner'
  expect(isStudioBackdrop(ship)).toBe(false)
})

it('uses world transforms and instance bounds', () => {
  const parent = new THREE.Group()
  parent.position.set(100, 0, 0)
  const instances = new THREE.InstancedMesh(new THREE.BoxGeometry(2, 2, 2), undefined, 2)
  instances.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 0, 0))
  instances.setMatrixAt(1, new THREE.Matrix4().makeTranslation(20, 0, 0))
  parent.add(instances)
  expect(studioFocusBounds(instances)?.min.x).toBe(99)
  expect(studioFocusBounds(instances)?.max.x).toBe(121)
})

it.each([16 / 9, 9 / 16, 1])('keeps a long subject inside the viewport at aspect %s', (aspect) => {
  const box = new THREE.Box3(new THREE.Vector3(-130, -10, -20), new THREE.Vector3(130, 30, 20))
  const camera = new THREE.PerspectiveCamera(45, aspect, 0.01, 10000)
  camera.position.set(7, 5, 8)
  const target = new THREE.Vector3(0, 0.7, 0)
  const direction = camera.position.clone().sub(target).normalize()
  const fit = fitStudioBounds(box, camera, target)
  expect(fit.position.clone().sub(fit.center).normalize().distanceTo(direction)).toBeLessThan(1e-8)
  camera.position.copy(fit.position)
  camera.lookAt(fit.center)
  camera.updateMatrixWorld(true)
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        const projected = new THREE.Vector3(x, y, z).project(camera)
        expect(Math.abs(projected.x)).toBeLessThanOrEqual(1 / 1.2 + 1e-8)
        expect(Math.abs(projected.y)).toBeLessThanOrEqual(1 / 1.2 + 1e-8)
        expect(projected.z).toBeGreaterThan(-1)
        expect(projected.z).toBeLessThan(1)
      }
    }
  }
})

it('prefers a dominant scene branch but keeps explicit groups and balanced scenes intact', () => {
  const root = new THREE.Group()
  const scene = new THREE.Group()
  root.add(scene)
  const subject = new THREE.Group()
  subject.add(new THREE.Mesh(new THREE.BoxGeometry(20, 10, 10, 10, 10, 10)))
  const distant = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2))
  distant.position.set(500, 100, 0)
  scene.add(subject, distant)
  expect(studioSceneFocusBounds(root)?.max.x).toBe(10)
  root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1)))
  expect(studioSceneFocusBounds(root)?.max.x).toBe(10)
  expect(studioFocusBounds(scene)?.max.x).toBe(501)
  const peer = subject.clone()
  peer.position.x = -100
  scene.add(peer)
  expect(studioSceneFocusBounds(root)?.min.x).toBe(-110)
  expect(studioSceneFocusBounds(root)?.max.x).toBe(501)
})

it('keeps a tracked subject within frame across aspect ratios, roll and moving off-centre pivots', () => {
  const bounds = new THREE.Box3(new THREE.Vector3(40, 0, -70), new THREE.Vector3(44, 3, -62))
  for (const aspect of [16 / 9, 9 / 16]) {
    const camera = new THREE.PerspectiveCamera(38, aspect, 0.1, 500)
    const roll = Math.PI / 5
    const fit = frameTrackedSubject(
      bounds,
      camera,
      new THREE.Vector3(42, 1, -64),
      new THREE.Vector3(0, 1, 0),
      aspect,
      roll,
    )
    expect(fit.lookAt.toArray()).toEqual([42, 1.5, -66])
    camera.position.copy(fit.position)
    camera.lookAt(fit.lookAt)
    camera.rotateZ(roll)
    camera.updateMatrixWorld(true)
    for (const x of [40, 44])
      for (const y of [0, 3])
        for (const z of [-70, -62]) {
          const point = new THREE.Vector3(x, y, z).project(camera)
          expect(Math.abs(point.x)).toBeLessThanOrEqual(1 / 1.15 + 1e-8)
          expect(Math.abs(point.y)).toBeLessThanOrEqual(1 / 1.15 + 1e-8)
          expect(point.z).toBeGreaterThan(-1)
          expect(point.z).toBeLessThan(1)
        }
    const again = frameTrackedSubject(bounds, camera, fit.position, fit.lookAt, aspect, roll)
    expect(again.position.distanceTo(fit.position)).toBeLessThan(1e-8)
  }
})
