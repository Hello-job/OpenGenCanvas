import {
  Box3,
  Color,
  Matrix4,
  MeshStandardMaterial,
  type Group,
  type Material,
  type Object3D,
  Vector3,
} from 'three'
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js'

type MaterialObject = Object3D & { material: Material | Material[] }

function hasMaterial(object: Object3D): object is MaterialObject {
  return 'material' in object && Boolean((object as MaterialObject).material)
}

function cloneMaterial(material: Material | Material[]) {
  return Array.isArray(material) ? material.map((item) => item.clone()) : material.clone()
}

function tintMaterial(material: Material | Material[], color: string) {
  const nextColor = new Color(color)
  const materials = Array.isArray(material) ? material : [material]

  materials.forEach((item) => {
    if (item instanceof MeshStandardMaterial && item.name !== 'SK_Mannequin_M_UE4Man_ChestLogo') {
      item.color.copy(nextColor)
      item.roughness = 0.32
      item.metalness = 0.16
      item.needsUpdate = true
    }
  })
}

export function cloneMannequinScene(source: Group) {
  const scene = cloneSkeleton(source) as Group
  scene.traverse((object) => {
    object.frustumCulled = false
    if (!hasMaterial(object)) return
    object.castShadow = true
    object.receiveShadow = true
    object.material = cloneMaterial(object.material)
  })
  return scene
}

export function tintMannequinScene(scene: Group, color: string) {
  scene.traverse((object) => {
    if (hasMaterial(object)) tintMaterial(object.material, color)
  })
}

function getBoundsInParentLocal(object: Object3D) {
  ;(object.parent ?? object).updateMatrixWorld(true)
  const worldBounds = new Box3().setFromObject(object, true)
  if (!object.parent || worldBounds.isEmpty()) return worldBounds

  const parentInverse = new Matrix4().copy(object.parent.matrixWorld).invert()
  const bounds = new Box3().makeEmpty()
  const vertex = new Vector3()
  const xValues = [worldBounds.min.x, worldBounds.max.x]
  const yValues = [worldBounds.min.y, worldBounds.max.y]
  const zValues = [worldBounds.min.z, worldBounds.max.z]

  xValues.forEach((x) => {
    yValues.forEach((y) => {
      zValues.forEach((z) => {
        vertex.set(x, y, z).applyMatrix4(parentInverse)
        bounds.expandByPoint(vertex)
      })
    })
  })
  return bounds
}

export function alignMannequinToGround(scene: Group) {
  const rootX = scene.position.x
  const rootZ = scene.position.z
  scene.position.set(rootX, 0, rootZ)

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const bounds = getBoundsInParentLocal(scene)
    const correction = bounds.isEmpty() || !Number.isFinite(bounds.min.y) ? 0 : -bounds.min.y
    if (Math.abs(correction) < 0.00001) break
    scene.position.set(rootX, scene.position.y + correction, rootZ)
  }

  ;(scene.parent ?? scene).updateMatrixWorld(true)
}

export function normalizeCharacterScene(scene: Group, targetHeight = 2) {
  scene.position.set(0, 0, 0)
  scene.scale.setScalar(1)
  scene.updateMatrixWorld(true)
  const initialBounds = new Box3().setFromObject(scene, true)
  const size = initialBounds.getSize(new Vector3())
  const scale = Number.isFinite(size.y) && size.y > 0 ? targetHeight / size.y : 1
  scene.scale.setScalar(scale)
  scene.updateMatrixWorld(true)

  const bounds = new Box3().setFromObject(scene, true)
  const center = bounds.getCenter(new Vector3())
  scene.position.set(-center.x, -bounds.min.y, -center.z)
  scene.updateMatrixWorld(true)
}

export function disposeMannequinMaterials(scene: Group) {
  scene.traverse((object) => {
    if (!hasMaterial(object)) return
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    if ('geometry' in object) (object.geometry as { dispose: () => void }).dispose()
    for (const material of materials) {
      for (const value of Object.values(material))
        if (value && typeof value === 'object' && 'isTexture' in value && 'dispose' in value)
          (value as { dispose: () => void }).dispose()
      material.dispose()
    }
  })
}
