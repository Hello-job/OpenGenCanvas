import * as THREE from 'three'

// Generated/imported backgrounds remain editable in the tree, but should not dominate framing.
const backdropName =
  /^(?:sky(?:dome|sphere|box)?|environment|background|ocean|sea|ground|floor|天空(?:球|盒)?|海面|地面)(?:$|[\s_.-])/i

export function isStudioBackdrop(object: THREE.Object3D): boolean {
  for (let current: THREE.Object3D | null = object; current; current = current.parent) {
    if (backdropName.test(current.name)) return true
  }
  return false
}

export function studioFocusBounds(root: THREE.Object3D): THREE.Box3 | null {
  root.updateWorldMatrix(true, true)
  for (let parent = root.parent; parent; parent = parent.parent) {
    if (!parent.visible) return null
  }
  const result = new THREE.Box3()
  const visit = (object: THREE.Object3D) => {
    if (!object.visible || isStudioBackdrop(object)) return
    if (
      object instanceof THREE.Mesh ||
      object instanceof THREE.Line ||
      object instanceof THREE.Points
    ) {
      let local: THREE.Box3 | null
      if (object instanceof THREE.InstancedMesh || object instanceof THREE.SkinnedMesh) {
        object.computeBoundingBox()
        local = object.boundingBox
      } else {
        if (!object.geometry.boundingBox) object.geometry.computeBoundingBox()
        local = object.geometry.boundingBox
      }
      if (local && !local.isEmpty()) result.union(local.clone().applyMatrix4(object.matrixWorld))
    }
    object.children.forEach(visit)
  }
  visit(root)
  return result.isEmpty() ||
    ![...result.min.toArray(), ...result.max.toArray()].every(Number.isFinite)
    ? null
    : result
}

/** Fit every box corner in perspective, preserving the user's viewing direction. */
export function fitStudioBounds(
  box: THREE.Box3,
  camera: THREE.PerspectiveCamera,
  target: THREE.Vector3,
) {
  const center = box.getCenter(new THREE.Vector3())
  const back = camera.position.clone().sub(target)
  if (back.lengthSq() < 1e-8) back.set(1, 0.65, 1)
  back.normalize()
  const right = new THREE.Vector3().crossVectors(camera.up, back)
  if (right.lengthSq() < 1e-8) right.set(1, 0, 0)
  right.normalize()
  const up = new THREE.Vector3().crossVectors(back, right).normalize()
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2))
  const tanH = tanV * camera.aspect
  let distance = Math.max(camera.near * 2, 0.1)
  let depth = 0
  for (const x of [box.min.x, box.max.x]) {
    for (const y of [box.min.y, box.max.y]) {
      for (const z of [box.min.z, box.max.z]) {
        const corner = new THREE.Vector3(x, y, z).sub(center)
        const along = corner.dot(back)
        depth = Math.max(depth, Math.abs(along))
        distance = Math.max(
          distance,
          along + (Math.abs(corner.dot(right)) * 1.2) / tanH,
          along + (Math.abs(corner.dot(up)) * 1.2) / tanV,
          along + camera.near * 2,
        )
      }
    }
  }
  return {
    center,
    position: center.clone().addScaledVector(back, distance),
    far: distance + depth + 1,
  }
}

/** Automatic scene focus can prefer a dominant model branch over sparse distant set dressing.
 * Explicit object/group focus always uses studioFocusBounds instead. */
export function studioSceneFocusBounds(root: THREE.Object3D): THREE.Box3 | null {
  const weight = (object: THREE.Object3D): number => {
    if (!object.visible || isStudioBackdrop(object)) return 0
    const vertices =
      object instanceof THREE.Mesh ? (object.geometry.attributes.position?.count ?? 0) : 0
    return vertices + object.children.reduce((sum, child) => sum + weight(child), 0)
  }
  let wrapper = root
  while (true) {
    const branches = wrapper.children
      .map((object) => ({ object, weight: weight(object) }))
      .filter((branch) => branch.weight > 0)
    if (branches.length === 1 && !(wrapper instanceof THREE.Mesh)) {
      wrapper = branches[0].object
      continue
    }
    if (branches.length > 1 && !(wrapper instanceof THREE.Mesh)) {
      const total = branches.reduce((sum, branch) => sum + branch.weight, 0)
      const dominant = branches.reduce((best, branch) =>
        branch.weight > best.weight ? branch : best,
      )
      // Conservative fallback: a multi-subject scene still frames every visible subject.
      if (dominant.weight / total >= 0.8) return studioSceneFocusBounds(dominant.object)
    }
    return studioFocusBounds(root)
  }
}

/** Keep a bound subject in shot without introducing frame-dependent tracking lag. */
export function frameTrackedSubject(
  box: THREE.Box3,
  camera: THREE.PerspectiveCamera,
  position: THREE.Vector3,
  lookAt: THREE.Vector3,
  aspect: number,
  roll: number,
) {
  const aim = box.containsPoint(lookAt) ? lookAt.clone() : box.getCenter(new THREE.Vector3())
  const back = position.clone().sub(aim)
  const requestedDistance = back.length()
  if (requestedDistance < 1e-6) back.set(0, 0.3, 1)
  back.normalize()
  const orientation = new THREE.Quaternion().setFromRotationMatrix(
    new THREE.Matrix4().lookAt(aim.clone().add(back), aim, camera.up),
  )
  orientation.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), roll))
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(orientation)
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(orientation)
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2))
  const tanH = tanV * aspect
  let distance = requestedDistance
  let depth = 0
  for (const x of [box.min.x, box.max.x])
    for (const y of [box.min.y, box.max.y])
      for (const z of [box.min.z, box.max.z]) {
        const corner = new THREE.Vector3(x, y, z).sub(aim)
        const along = corner.dot(back)
        depth = Math.max(depth, Math.abs(along))
        distance = Math.max(
          distance,
          along + (Math.abs(corner.dot(right)) * 1.15) / tanH,
          along + (Math.abs(corner.dot(up)) * 1.15) / tanV,
          along + camera.near * 2,
        )
      }
  return {
    position: aim.clone().addScaledVector(back, distance),
    lookAt: aim,
    far: distance + depth + 1,
  }
}
