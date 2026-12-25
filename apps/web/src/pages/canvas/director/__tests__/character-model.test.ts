import { expect, it } from 'vitest'
import { Box3, BoxGeometry, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { normalizeCharacterScene } from '../utils/mannequin-model'

it('scales a rig without undoing parent translation or scale when posing different actors', () => {
  const actor = new Group()
  actor.position.set(3, 1, -2)
  actor.rotation.y = 0.9
  actor.scale.set(1.1, 1.5, 1.2)
  const rig = new Group()
  const body = new Mesh(new BoxGeometry(1, 4, 1), new MeshStandardMaterial())
  body.position.set(4, 3, -1)
  rig.add(body)
  actor.add(rig)
  for (const x of [3, -1.5]) {
    actor.position.x = x
    normalizeCharacterScene(rig)
    const bounds = new Box3().setFromObject(rig, true)
    const center = bounds.getCenter(new Vector3())
    expect(center.x).toBeCloseTo(x)
    expect(center.z).toBeCloseTo(-2)
    expect(bounds.min.y).toBeCloseTo(1)
    expect(bounds.max.y).toBeCloseTo(4)
  }
})
