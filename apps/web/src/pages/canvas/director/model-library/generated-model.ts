import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import { Box3, Color, Mesh, type Material, type Object3D } from 'three'
import type { DirectorSceneObject } from '@/types/director'

const models = new Map<string, Promise<GLTF>>()
const bounds = new Map<string, Box3>()

const modelKey = (object: DirectorSceneObject) => `${object.modelProjectId}/${object.modelAssetId}`
export const getDirectorLoadedModelBounds = (object: DirectorSceneObject) =>
  bounds.get(modelKey(object))

export function loadDirectorModel(object: DirectorSceneObject) {
  if (object.kind !== 'model' || !object.modelAssetId || !object.modelProjectId)
    throw new Error('三维模型引用无效')
  const url = `/api/v1/studios/${encodeURIComponent(object.modelProjectId)}/assets/${encodeURIComponent(object.modelAssetId)}`
  let promise = models.get(url)
  if (!promise) {
    promise = new GLTFLoader().loadAsync(url).then((asset) => {
      bounds.set(modelKey(object), new Box3().setFromObject(asset.scene))
      return asset
    })
    void promise.catch(() => {
      if (models.get(url) === promise) models.delete(url)
    })
    models.set(url, promise)
  }
  return promise
}

export function createDirectorModelInstance(source: Object3D, tint = '#ffffff') {
  const root = clone(source)
  const materials = new Set<Material>()
  const color = new Color(tint)
  root.traverse((object) => {
    if (object.type.endsWith('Light') || object.type.endsWith('Camera')) object.visible = false
    if (!(object instanceof Mesh)) return
    object.castShadow = true
    object.receiveShadow = true
    const copy = (original: Material) => {
      const material = original.clone()
      if ('color' in material && material.color instanceof Color) material.color.multiply(color)
      materials.add(material)
      return material
    }
    object.material = Array.isArray(object.material)
      ? object.material.map(copy)
      : copy(object.material)
  })
  const bounds = new Box3().setFromObject(root)
  return { root, bounds, dispose: () => materials.forEach((material) => material.dispose()) }
}
