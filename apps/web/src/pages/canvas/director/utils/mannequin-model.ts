import {
  Box3,
  Color,
  Matrix4,
  Mesh,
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

// Measure the posed meshes in their actor's coordinates. World-space bounds
// would cancel the actor placement on every pose, tint or animation change.
function getBoundsInParentLocal(object: Object3D) {
  object.parent?.updateWorldMatrix(true, false)
  object.updateMatrixWorld(true)
  const inverse = new Matrix4()
  if (object.parent) inverse.copy(object.parent.matrixWorld).invert()
  const transform = new Matrix4()
  const bounds = new Box3()
  const vertex = new Vector3()
  object.traverse((child) => {
    if (!(child instanceof Mesh)) return
    transform.multiplyMatrices(inverse, child.matrixWorld)
    const count = child.geometry.getAttribute('position')?.count ?? 0
    for (let index = 0; index < count; index++) {
      child.getVertexPosition(index, vertex)
      bounds.expandByPoint(vertex.applyMatrix4(transform))
    }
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
  const initialBounds = getBoundsInParentLocal(scene)
  if (initialBounds.isEmpty()) return
  const size = initialBounds.getSize(new Vector3())
  const scale = Number.isFinite(size.y) && size.y > 0 ? targetHeight / size.y : 1
  scene.scale.setScalar(scale)
  const center = initialBounds.getCenter(new Vector3())
  scene.position.set(-center.x, -initialBounds.min.y, -center.z).multiplyScalar(scale)
  scene.updateMatrixWorld(true)
}

export function disposeMannequinMaterials(scene: Group) {
  scene.traverse((object) => {
    if (!hasMaterial(object)) return
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    // Skeleton clones share geometry and texture data from useLoader.
    for (const material of materials) material.dispose()
  })
}
