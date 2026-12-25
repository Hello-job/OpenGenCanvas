import { FileLoader, Mesh, Texture, type Material } from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { DirectorPropModelDefinition } from './prop-models'

type CachedProp = {
  asset: Promise<GLTF>
  users: number
  timer?: ReturnType<typeof setTimeout>
}
const assets = new Map<string, CachedProp>()

async function readModel(url: string, parts: number) {
  const loader = new GLTFLoader()
  if (parts === 1) return loader.loadAsync(url)
  const file = new FileLoader().setResponseType('arraybuffer')
  const buffers = await Promise.all(
    Array.from({ length: parts }, async (_, index) => {
      const data = await file.loadAsync(url + '.part' + index)
      if (typeof data === 'string') throw new Error('模型文件格式错误')
      return new Uint8Array(data)
    }),
  )
  const data = new Uint8Array(buffers.reduce((size, part) => size + part.byteLength, 0))
  let offset = 0
  for (const part of buffers) {
    data.set(part, offset)
    offset += part.byteLength
  }
  return loader.parseAsync(data.buffer, '')
}

function disposeModel({ scene }: GLTF) {
  const materials = new Set<Material>()
  const textures = new Set<Texture>()
  scene.traverse((item) => {
    if (!(item instanceof Mesh)) return
    item.geometry.dispose()
    for (const material of Array.isArray(item.material) ? item.material : [item.material])
      materials.add(material)
  })
  for (const material of materials) {
    for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value)
    material.dispose()
  }
  for (const texture of textures) {
    texture.dispose()
    if (typeof ImageBitmap !== 'undefined' && texture.source.data instanceof ImageBitmap)
      texture.source.data.close()
  }
}

// The scene, camera previews and capture may use the same mesh concurrently.
// Also release a completed load whose Suspense boundary closed before commit.
function releaseWhenIdle(id: string, entry: CachedProp) {
  if (entry.users || entry.timer) return
  entry.timer = setTimeout(() => {
    if (entry.users || assets.get(id) !== entry) return
    assets.delete(id)
    void entry.asset.then(disposeModel, () => {})
  }, 15000)
}

export function loadPropAsset(model: DirectorPropModelDefinition) {
  const { id, glbUrl, parts = 1 } = model
  if (!glbUrl) throw new Error('道具没有模型文件')
  const cached = assets.get(id)
  if (cached) return cached.asset
  const entry: CachedProp = { asset: readModel(glbUrl, parts), users: 0 }
  assets.set(id, entry)
  void entry.asset.then(
    () => releaseWhenIdle(id, entry),
    () => releaseWhenIdle(id, entry),
  )
  return entry.asset
}

export function retainPropAsset({ id }: DirectorPropModelDefinition) {
  const entry = assets.get(id)
  if (!entry) return
  clearTimeout(entry.timer)
  entry.timer = undefined
  entry.users++
  return () => {
    entry.users--
    releaseWhenIdle(id, entry)
  }
}
