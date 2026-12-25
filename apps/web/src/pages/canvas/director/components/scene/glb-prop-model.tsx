import { use, useEffect, useMemo } from 'react'
import { Color, Mesh, MeshStandardMaterial, type Material } from 'three'
import type { DirectorPropModelDefinition } from '../../model-library/prop-models'
import { loadPropAsset, retainPropAsset } from '../../model-library/prop-loader'

export function GlbPropModel({
  model,
  color,
}: {
  model: DirectorPropModelDefinition
  color: string
}) {
  const { scene } = use(loadPropAsset(model))
  useEffect(() => retainPropAsset(model), [model])
  const instance = useMemo(() => {
    const root = scene.clone(true)
    // 各实例独立着色，几何体与纹理沿用加载缓存。
    const materials = new Map<MeshStandardMaterial, MeshStandardMaterial>()
    function copyMaterial(source: Material) {
      if (!(source instanceof MeshStandardMaterial)) return source
      const existing = materials.get(source)
      if (existing) return existing
      const copy = source.clone()
      materials.set(source, copy)
      return copy
    }
    root.traverse((object) => {
      if (!(object instanceof Mesh)) return
      object.castShadow = true
      object.receiveShadow = true
      object.material = Array.isArray(object.material)
        ? object.material.map(copyMaterial)
        : copyMaterial(object.material)
    })
    return { root, materials }
  }, [scene])
  useEffect(() => {
    const tint = new Color(color)
    instance.materials.forEach((material, source) => {
      material.color.copy(source.color).multiply(tint)
    })
  }, [color, instance])
  useEffect(
    () => () => {
      instance.materials.forEach((material) => material.dispose())
    },
    [instance],
  )

  return <primitive object={instance.root} dispose={null} />
}
