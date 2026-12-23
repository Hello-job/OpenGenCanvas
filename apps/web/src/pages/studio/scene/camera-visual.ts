import * as THREE from 'three'

/** Editor-only camera body. Kept outside the document so it never enters exports. */
export class StudioCameraVisual extends THREE.Group {
  private projection: THREE.Matrix4 | null = null
  private readonly bodyMaterial = new THREE.MeshBasicMaterial({ color: '#737373' })
  private readonly lensMaterial = new THREE.MeshBasicMaterial({ color: '#bdbdbd' })
  private readonly frustum = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: '#d4d4d4', transparent: true, opacity: 0.65 }),
  )

  constructor(
    readonly camera: THREE.Camera,
    id: string,
  ) {
    super()
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.8, 0.75), this.bodyMaterial)
    body.position.z = 0.45
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.23, 0.45, 16), this.lensMaterial)
    lens.rotation.x = Math.PI / 2
    lens.position.z = -0.15
    const glass = new THREE.Mesh(
      new THREE.CircleGeometry(0.23, 16),
      new THREE.MeshBasicMaterial({ color: '#262626', side: THREE.DoubleSide }),
    )
    glass.position.z = -0.38
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.12, 0.22), this.lensMaterial)
    handle.position.set(0, 0.5, 0.45)
    this.add(body, lens, glass, handle, this.frustum)
    this.traverse((object) => {
      object.userData.studioRuntimeId = id
    })
    // Frustum lines describe the camera; only the solid body is a pick target.
    this.frustum.raycast = () => {}
  }

  sync(selected: boolean, view: THREE.PerspectiveCamera, height: number) {
    this.camera.getWorldPosition(this.position)
    this.camera.getWorldQuaternion(this.quaternion)
    let visible = true
    for (let ancestor: THREE.Object3D | null = this.camera; ancestor; ancestor = ancestor.parent)
      visible &&= ancestor.visible
    this.visible = visible
    const distance = this.position.distanceTo(view.position)
    this.scale.setScalar(
      Math.max(
        1,
        (distance * Math.tan(THREE.MathUtils.degToRad(view.fov / 2)) * 48) / Math.max(height, 1),
      ),
    )
    this.bodyMaterial.color.set(selected ? '#bdbdbd' : '#737373')
    this.frustum.visible = selected
    if (selected && !this.projection?.equals(this.camera.projectionMatrixInverse)) {
      this.projection = this.camera.projectionMatrixInverse.clone()
      const corners = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([x, y]) => {
        const point = new THREE.Vector3(x, y, 0).applyMatrix4(this.camera.projectionMatrixInverse)
        return this.camera instanceof THREE.OrthographicCamera
          ? point.setZ(-2.5)
          : point.multiplyScalar(2.5 / Math.abs(point.z))
      })
      const points: THREE.Vector3[] = []
      corners.forEach((corner, index) =>
        points.push(new THREE.Vector3(), corner, corner, corners[(index + 1) % 4]),
      )
      this.frustum.geometry.setFromPoints(points)
      this.frustum.geometry.computeBoundingSphere()
    }
    this.updateMatrixWorld(true)
  }

  dispose() {
    const materials = new Set<THREE.Material>()
    this.traverse((object) => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.LineSegments)) return
      object.geometry.dispose()
      for (const material of Array.isArray(object.material) ? object.material : [object.material])
        materials.add(material)
    })
    materials.forEach((material) => material.dispose())
  }
}
