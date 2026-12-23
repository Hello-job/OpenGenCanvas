import { afterEach, expect, it, vi } from 'vitest'
import { Group, Mesh, MeshStandardMaterial, SphereGeometry, PerspectiveCamera, Box3 } from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { createDirectorModelInstance } from '@/pages/canvas/director/model-library/generated-model'
import { waitForDirectorViewportFrame } from '@/pages/canvas/director/rendering/capture'
import type { DirectorDeskProject } from '@/types/director'

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('preserves real hierarchy and geometry while isolating per-instance edits and materials', () => {
  const root = new Group(),
    branch = new Group()
  branch.name = 'structure'
  branch.position.set(0, 2, 0)
  const material = new MeshStandardMaterial({ color: '#91a255', roughness: 0.8 })
  const mesh = new Mesh(new SphereGeometry(1, 16, 12), material)
  mesh.name = 'surface'
  branch.add(mesh)
  root.add(branch, new PerspectiveCamera())
  const a = createDirectorModelInstance(root),
    b = createDirectorModelInstance(root, '#888888')
  const aMesh = a.root.getObjectByName('surface') as Mesh
  const bMesh = b.root.getObjectByName('surface') as Mesh
  expect(aMesh.geometry).toBe(mesh.geometry)
  expect(a.root.getObjectByName('structure')?.position.y).toBe(2)
  expect(aMesh.material).not.toBe(bMesh.material)
  expect((aMesh.material as MeshStandardMaterial).color.getHexString()).toBe('91a255')
  expect((bMesh.material as MeshStandardMaterial).color.getHexString()).not.toBe('91a255')
  expect(material.color.getHexString()).toBe('91a255')
  expect(a.root.children[1].visible).toBe(false)
  expect(a.bounds).toEqual(new Box3().setFromObject(a.root))
  const geometryDispose = vi.spyOn(mesh.geometry, 'dispose')
  a.dispose()
  b.dispose()
  expect(geometryDispose).not.toHaveBeenCalled()
})

it('waits for shared owned-model loading before capture frames and propagates loading errors', async () => {
  let complete!: (asset: GLTF) => void
  const load = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockImplementationOnce(
    () =>
      new Promise<GLTF>((resolve) => {
        complete = resolve
      }),
  )
  const frame = vi.fn<typeof requestAnimationFrame>((callback) => {
    callback(0)
    return 1
  })
  vi.stubGlobal('requestAnimationFrame', frame)
  const project = {
    objects: [
      {
        id: 'model',
        kind: 'model',
        modelAssetId: crypto.randomUUID(),
        modelProjectId: crypto.randomUUID(),
      },
    ],
  } as DirectorDeskProject
  const first = waitForDirectorViewportFrame(project),
    second = waitForDirectorViewportFrame(project)
  expect(load).toHaveBeenCalledOnce()
  expect(load.mock.calls[0][0]).toMatch(/^\/api\/v1\/studios\/.+\/assets\//)
  expect(frame).not.toHaveBeenCalled()
  complete({ scene: new Group(), animations: [] } as unknown as GLTF)
  await Promise.all([first, second])
  expect(frame).toHaveBeenCalledTimes(4)
  project.objects[0].modelAssetId = crypto.randomUUID()
  load.mockRejectedValueOnce(new Error('model download failed'))
  await expect(waitForDirectorViewportFrame(project)).rejects.toThrow('model download failed')
  expect(frame).toHaveBeenCalledTimes(4)
  load.mockResolvedValueOnce({ scene: new Group(), animations: [] } as unknown as GLTF)
  await waitForDirectorViewportFrame(project)
  expect(load).toHaveBeenCalledTimes(3)
})
