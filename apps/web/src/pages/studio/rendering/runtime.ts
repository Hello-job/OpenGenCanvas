import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import { studioMessages } from '@/i18n/messages/studio'
import { encodeCanvasFrames } from '@/lib/media/video/encode-frames'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { TransformControls } from 'three/addons/controls/TransformControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type {
  StudioAsset,
  StudioDocument,
  StudioTreeItem,
  StudioVector,
  StudioCameraPath,
} from '@/types/studio'
import { sampleActorTrack, studioShotAt } from '@/pages/studio/scene/choreography'
import { sampleCameraPath } from '@/pages/studio/scene/motion'
import { repairLegacyCameraTracks } from '@/pages/studio/scene/glb-animation'
import { StudioCameraVisual } from '@/pages/studio/scene/camera-visual'
import {
  fitStudioBounds,
  frameTrackedSubject,
  isStudioBackdrop,
  studioFocusBounds,
  studioSceneFocusBounds,
} from '@/pages/studio/scene/framing'

type Callbacks = {
  tree: (items: StudioTreeItem[]) => void
  select: (id: string | null) => void
  change: (item: StudioTreeItem) => void
  time: (time: number) => void
  error: (message: string) => void
  editing: (editing: boolean) => void
}
const disposeObject = (root: THREE.Object3D) =>
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return
    object.geometry.dispose()
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      for (const value of Object.values(material))
        if (value instanceof THREE.Texture) value.dispose()
      material.dispose()
    }
  })

export class StudioRuntime {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  readonly root = new THREE.Group()
  readonly helpers = new THREE.Group()
  readonly orbit = new THREE.PerspectiveCamera(45, 1, 0.01, 10000)
  readonly controls: OrbitControls
  readonly transform: TransformControls
  private readonly grid = new THREE.GridHelper(200, 100, '#454545', '#303030')
  private readonly draco = new DRACOLoader().setDecoderPath('/studio/draco/')
  private readonly loader = new GLTFLoader()
    .setDRACOLoader(this.draco)
    .setMeshoptDecoder(MeshoptDecoder)
  private readonly lights = new THREE.Group()
  private objects = new Map<string, THREE.Object3D>()
  private rest = new Map<
    string,
    { position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 }
  >()
  private original = new Map<
    string,
    { color?: string; fov?: number; visible: boolean; name: string }
  >()
  private mixers: THREE.AnimationMixer[] = []
  private animations: THREE.AnimationClip[] = []
  private animatedPose = new Map<
    string,
    { position: THREE.Vector3; quaternion: THREE.Quaternion; scale: THREE.Vector3 }
  >()
  private document: StudioDocument | null = null
  private assetSignature = ''
  private generation = 0
  private controller: AbortController | null = null
  private resize: ResizeObserver
  private frame = 0
  private lastFrame = 0
  private lastTimeUpdate = 0
  private selectedId: string | null = null
  private viewNavigated = false
  private initialViewFitted = false
  private cameraId: string | null = null
  private cameraPreview: HTMLElement | null = null
  private playing = false
  private playbackRate = 1
  private exporting = false
  private time = 0
  private disposed = false
  private editing = false
  private moved = false
  private editStart: {
    position: THREE.Vector3
    quaternion: THREE.Quaternion
    scale: THREE.Vector3
    saved: StudioTreeItem
  } | null = null
  private readonly pathHelpers = new THREE.Group()
  private readonly cameraHelpers = new THREE.Group()
  private readonly cameraVisuals = new Map<string, StudioCameraVisual>()
  private beforeTop: { position: THREE.Vector3; quaternion: THREE.Quaternion } | null = null
  private down = { x: 0, y: 0 }
  private selection = new THREE.BoxHelper(new THREE.Object3D(), '#e0e0e0')

  constructor(
    private host: HTMLElement,
    private callbacks: Callbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.host.appendChild(this.renderer.domElement)
    this.renderer.domElement.className = 'block size-full touch-none outline-none'
    this.renderer.domElement.tabIndex = 0
    this.renderer.domElement.setAttribute('aria-label', '3D 场景')
    this.orbit.position.set(7, 5, 8)
    this.controls = new OrbitControls(this.orbit, this.renderer.domElement)
    this.controls.target.set(0, 0.7, 0)
    this.controls.addEventListener('start', () => {
      this.viewNavigated = true
    })
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.08
    this.transform = new TransformControls(this.orbit, this.renderer.domElement)
    this.transform.setSize(0.8)
    this.transform.addEventListener('dragging-changed', (event) => {
      this.editing = !!event.value
      this.controls.enabled = !event.value && !this.cameraId
      if (event.value) {
        this.playing = false
        this.moved = false
        const object = this.transform.object,
          id = this.selectedId,
          item = id ? this.readItem(id) : null,
          rest = id ? this.rest.get(id) : null
        if (object && item && rest) {
          const saved =
            this.document?.entities.find((entry) => entry.id === id) ??
            this.document?.overrides.find((entry) => entry.id === id)
          this.editStart = {
            position: object.position.clone(),
            quaternion: object.quaternion.clone(),
            scale: object.scale.clone(),
            saved: {
              ...item,
              position: saved?.position ?? (rest.position.toArray() as StudioVector),
              rotation: saved?.rotation ?? [
                new THREE.Euler().setFromQuaternion(rest.quaternion).x,
                new THREE.Euler().setFromQuaternion(rest.quaternion).y,
                new THREE.Euler().setFromQuaternion(rest.quaternion).z,
              ],
              scale: saved?.scale ?? (rest.scale.toArray() as StudioVector),
            },
          }
        }
      } else if (this.moved && this.selectedId) {
        const item = this.readItem(this.selectedId)
        if (item && this.editStart) {
          const start = this.editStart,
            object = this.transform.object!
          item.position = new THREE.Vector3(...start.saved.position)
            .add(object.position.clone().sub(start.position))
            .toArray() as StudioVector
          const quaternion = new THREE.Quaternion()
              .setFromEuler(new THREE.Euler(...start.saved.rotation))
              .multiply(start.quaternion.clone().invert().multiply(object.quaternion)),
            rotation = new THREE.Euler().setFromQuaternion(quaternion)
          item.rotation = [rotation.x, rotation.y, rotation.z]
          item.scale = new THREE.Vector3(...start.saved.scale)
            .multiply(object.scale.clone().divide(start.scale))
            .toArray() as StudioVector
          this.callbacks.change(item)
        }
        this.editStart = null
        this.publishTree()
      }
      this.callbacks.editing(this.editing)
    })
    this.transform.addEventListener('objectChange', () => {
      this.moved = true
      this.selection.update()
    })
    this.helpers.add(
      this.transform.getHelper(),
      this.selection,
      this.grid,
      this.pathHelpers,
      this.cameraHelpers,
    )
    for (const material of Array.isArray(this.grid.material)
      ? this.grid.material
      : [this.grid.material]) {
      material.transparent = true
      material.opacity = 0.35
      material.depthWrite = false
    }
    this.selection.visible = false
    this.scene.add(this.root, this.helpers, this.lights)
    const hemi = new THREE.HemisphereLight('#ffffff', '#777777', 2)
    const sun = new THREE.DirectionalLight('#ffffff', 3)
    sun.position.set(5, 9, 5)
    sun.castShadow = true
    sun.shadow.mapSize.set(1024, 1024)
    sun.shadow.camera.left = -20
    sun.shadow.camera.right = 20
    sun.shadow.camera.top = 20
    sun.shadow.camera.bottom = -20
    this.lights.add(hemi, sun)
    this.resize = new ResizeObserver(() => this.resizeViewport())
    this.resize.observe(host)
    this.renderer.domElement.addEventListener('pointerdown', this.pointerDown)
    this.renderer.domElement.addEventListener('pointerup', this.pointerUp)
    this.renderer.domElement.addEventListener('webglcontextlost', this.contextLost)
    this.resizeViewport()
    this.frame = requestAnimationFrame(this.tick)
  }

  private contextLost = (event: Event) => {
    event.preventDefault()
    this.callbacks.error('3D 渲染上下文已中断，请重新载入；场景草稿已保留')
  }
  private resizeViewport() {
    const width = Math.max(1, this.host.clientWidth),
      height = Math.max(1, this.host.clientHeight)
    this.renderer.setSize(width, height, false)
    this.orbit.aspect = width / height
    this.orbit.updateProjectionMatrix()
  }
  private pointerDown = (event: PointerEvent) => {
    this.down = { x: event.clientX, y: event.clientY }
  }
  private pointerUp = (event: PointerEvent) => {
    if (
      event.button !== 0 ||
      this.editing ||
      this.transform.axis ||
      Math.hypot(event.clientX - this.down.x, event.clientY - this.down.y) > 4
    )
      return
    const box = this.renderer.domElement.getBoundingClientRect()
    const pointer = new THREE.Vector2(
      ((event.clientX - box.left) / box.width) * 2 - 1,
      (-(event.clientY - box.top) / box.height) * 2 + 1,
    )
    const ray = new THREE.Raycaster()
    ray.setFromCamera(pointer, this.activeCamera())
    const targets = this.helpers.visible
      ? [...this.root.children, ...this.cameraHelpers.children]
      : this.root.children
    const picked = ray.intersectObjects(targets, true).find((hit) => {
      if (isStudioBackdrop(hit.object)) return false
      let object: THREE.Object3D | null = hit.object
      while (object && object !== this.root) {
        if (!object.visible) return false
        object = object.parent
      }
      return true
    })?.object
    this.callbacks.select(picked ? this.idOf(picked) : null)
  }

  private idOf(object: THREE.Object3D): string {
    return String(object.userData.studioRuntimeId ?? '')
  }
  private index(root: THREE.Object3D, prefix: string) {
    const seen = new Set<string>()
    const visit = (object: THREE.Object3D, path: number[], scope = prefix) => {
      if (object instanceof THREE.Bone) return
      const nodePath = typeof object.userData.studioEntityId === 'string' ? [] : path
      const stable =
        typeof object.userData.studioId === 'string' &&
        /^[A-Za-z0-9_-]{1,100}$/.test(object.userData.studioId)
          ? object.userData.studioId
          : `node-${nodePath.join('-')}`
      scope =
        typeof object.userData.studioEntityId === 'string' ? object.userData.studioEntityId : scope
      let id =
        typeof object.userData.studioEntityId === 'string'
          ? object.userData.studioEntityId
          : `${scope}/${stable}`
      if (seen.has(id)) id = `${scope}/node-${nodePath.join('-')}`
      seen.add(id)
      object.userData.studioRuntimeId = id
      this.objects.set(id, object)
      this.rest.set(id, {
        position: object.position.clone(),
        quaternion: object.quaternion.clone(),
        scale: object.scale.clone(),
      })
      const material =
        object instanceof THREE.Mesh
          ? Array.isArray(object.material)
            ? object.material[0]
            : object.material
          : null
      this.original.set(id, {
        name: object.name || stable,
        visible: object.visible,
        color:
          material && 'color' in material
            ? `#${(material as THREE.MeshStandardMaterial).color.getHexString()}`
            : undefined,
        fov: object instanceof THREE.PerspectiveCamera ? object.fov : undefined,
      })
      object.children.forEach((child, i) => visit(child, [...nodePath, i], scope))
    }
    root.children.forEach((child, i) => visit(child, [i]))
  }

  convertPathTracking(
    path: StudioCameraPath,
    tracking: 'follow' | 'look-at',
  ): StudioCameraPath | null {
    if ((path.tracking ?? 'look-at') === tracking) return path
    const subject = path.targetId ? this.objects.get(path.targetId) : undefined
    if (!subject) return null
    const origin = subject.getWorldPosition(new THREE.Vector3())
    const rotation =
      path.followSpace === 'world'
        ? new THREE.Quaternion()
        : subject.getWorldQuaternion(new THREE.Quaternion())
    const convert = (value: StudioVector) => {
      const v = new THREE.Vector3(...value)
      return (
        tracking === 'follow'
          ? v.sub(origin).applyQuaternion(rotation.clone().invert())
          : v.applyQuaternion(rotation).add(origin)
      ).toArray() as StudioVector
    }
    return {
      ...path,
      tracking,
      points: path.points.map(convert),
      lookAt: tracking === 'follow' ? [0, 0, 0] : convert(path.lookAt),
    }
  }

  private reportedTrackingErrors = new Set<string>()
  private loadedSignature = ''

  readEditorObjects(ids: string[]) {
    if (!this.assetSignature || this.loadedSignature !== this.assetSignature) return null
    return ids.map((id) => this.readItem(id)).filter((item) => item !== null)
  }

  async setDocument(document: StudioDocument, assets: StudioAsset[]) {
    if (this.document !== document) {
      this.reportedTrackingErrors.clear()
      for (const child of this.pathHelpers.children.slice()) {
        this.pathHelpers.remove(child)
        disposeObject(child)
      }
      for (const path of document.paths) {
        // A target-relative rail is not a static world-space helper.
        if (path.tracking === 'follow') continue
        const points = Array.from(
          { length: 81 },
          (_, i) =>
            new THREE.Vector3(
              ...sampleCameraPath(path, path.start + (path.duration * i) / 80).position,
            ),
        )
        this.pathHelpers.add(
          new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(points),
            new THREE.LineBasicMaterial({ color: '#b3b3b3', transparent: true, opacity: 0.65 }),
          ),
        )
      }
    }
    this.document = document
    this.scene.background = new THREE.Color(document.background)
    this.lights.children.forEach((light) => {
      if (light instanceof THREE.Light)
        light.intensity =
          document.environmentIntensity * (light instanceof THREE.HemisphereLight ? 2 : 3)
    })
    const signature = JSON.stringify([
      document.baseAssetId,
      document.entities.map(({ id, kind, parentId, assetId }) => ({ id, kind, parentId, assetId })),
    ])
    if (signature !== this.assetSignature) {
      this.assetSignature = signature
      const generation = ++this.generation
      this.controller?.abort()
      const controller = new AbortController()
      this.controller = controller
      const root = new THREE.Group(),
        mixers: THREE.AnimationMixer[] = [],
        clips: THREE.AnimationClip[] = []
      const assetMap = new Map(assets.map((a) => [a.id, a]))
      const load = async (assetId: string, into: THREE.Group) => {
        const asset = assetMap.get(assetId)
        if (!asset) throw new Error('模型素材不存在，请重新载入项目')
        const response = await sessionFetch(asset.url, {
          signal: controller.signal,
          credentials: 'same-origin',
        })
        if (!response.ok) throw new Error('模型读取失败')
        const repaired = repairLegacyCameraTracks(await response.arrayBuffer())
        const gltf = await this.loader.parseAsync(repaired.bytes, '')
        gltf.scene.traverse((object) => {
          delete object.userData.studioEntityId
          delete object.userData.studioRuntimeId
        })
        gltf.scene.name ||= '场景'
        into.add(gltf.scene)
        if (gltf.animations.length) {
          for (const [clipIndex, clip] of gltf.animations.entries())
            for (const track of clip.tracks) {
              const binding = THREE.PropertyBinding.parseTrackName(track.name)
              const target = THREE.PropertyBinding.findNode(gltf.scene, binding.nodeName)
              if (
                target instanceof THREE.Camera &&
                binding.propertyName === 'quaternion' &&
                repaired.cameraRotationClips.includes(clipIndex) &&
                track.values.length >= 4
              ) {
                const first = new THREE.Quaternion().fromArray(track.values),
                  initialDirection = new THREE.Vector3(0, 0, -1).applyQuaternion(target.quaternion),
                  animatedDirection = new THREE.Vector3(0, 0, -1).applyQuaternion(first)
                // Legacy Object3D.lookAt samples face +Z; a camera faces -Z.
                if (first.lengthSq() > 0.5 && initialDirection.dot(animatedDirection) < -0.5) {
                  const turn = new THREE.Quaternion().setFromAxisAngle(
                    new THREE.Vector3(0, 1, 0),
                    Math.PI,
                  )
                  for (let i = 0; i < track.values.length; i += 4)
                    new THREE.Quaternion()
                      .fromArray(track.values, i)
                      .multiply(turn)
                      .toArray(track.values, i)
                }
              }
              if (target instanceof THREE.Object3D && binding.nodeName)
                track.name = track.name.replace(binding.nodeName, target.uuid)
            }
          const mixer = new THREE.AnimationMixer(gltf.scene)
          gltf.animations.forEach((clip) => mixer.clipAction(clip).play())
          mixers.push(mixer)
          clips.push(...gltf.animations)
        }
      }
      try {
        if (document.baseAssetId) await load(document.baseAssetId, root)
        const entities = new Map<string, THREE.Object3D>()
        for (const entity of document.entities) {
          let object: THREE.Object3D
          const material = () =>
            new THREE.MeshStandardMaterial({
              color: entity.color,
              roughness: entity.roughness,
              metalness: entity.metalness,
            })
          switch (entity.kind) {
            case 'camera':
              object = new THREE.PerspectiveCamera(entity.fov ?? 45, 16 / 9, 0.01, 10000)
              break
            case 'light':
              object =
                entity.lightType === 'directional'
                  ? new THREE.DirectionalLight(entity.color, entity.intensity ?? 5)
                  : entity.lightType === 'spot'
                    ? new THREE.SpotLight(entity.color, entity.intensity ?? 5)
                    : new THREE.PointLight(entity.color, entity.intensity ?? 5)
              break
            case 'group':
            case 'model':
              object = new THREE.Group()
              break
            default: {
              const geometry =
                entity.kind === 'sphere'
                  ? new THREE.SphereGeometry(0.5, 32, 24)
                  : entity.kind === 'cylinder'
                    ? new THREE.CylinderGeometry(0.5, 0.5, 1, 32)
                    : entity.kind === 'cone'
                      ? new THREE.ConeGeometry(0.5, 1, 32)
                      : entity.kind === 'plane'
                        ? new THREE.PlaneGeometry(4, 4)
                        : entity.kind === 'torus'
                          ? new THREE.TorusGeometry(0.6, 0.2, 16, 40)
                          : new THREE.BoxGeometry(1, 1, 1)
              object = new THREE.Mesh(geometry, material())
            }
          }
          object.name = entity.name
          object.userData.studioId = entity.id
          object.position.fromArray(entity.position)
          object.rotation.set(...entity.rotation)
          object.scale.fromArray(entity.scale)
          object.visible = entity.visible
          entities.set(entity.id, object)
          if (entity.kind === 'model' && entity.assetId)
            await load(entity.assetId, object as THREE.Group)
        }
        for (const entity of document.entities)
          (entities.get(entity.parentId ?? '') ?? root).add(entities.get(entity.id)!)
        if (this.disposed || generation !== this.generation) {
          disposeObject(root)
          return
        }
        this.transform.detach()
        this.selection.visible = false
        disposeObject(this.root)
        this.root.clear()
        this.objects.clear()
        this.rest.clear()
        this.original.clear()
        this.animatedPose.clear()
        if (root.children.length) this.root.add(...root.children)
        this.mixers.forEach((mixer) => mixer.stopAllAction())
        this.mixers = mixers
        this.animations = clips
        for (const [id, object] of entities) object.userData.studioEntityId = id
        this.index(this.root, 'base')
        // Explicit editor entities keep their IDs across source changes/imports.
        for (const entity of document.entities) {
          const object = entities.get(entity.id)!,
            old = this.idOf(object)
          this.objects.delete(old)
          this.objects.set(entity.id, object)
          object.userData.studioRuntimeId = entity.id
          const rest = this.rest.get(old),
            original = this.original.get(old)
          if (rest) {
            this.rest.delete(old)
            this.rest.set(entity.id, rest)
          }
          if (original) {
            this.original.delete(old)
            this.original.set(entity.id, original)
          }
        }
        this.cameraVisuals.forEach((visual) => visual.dispose())
        this.cameraVisuals.clear()
        this.cameraHelpers.clear()
        for (const [id, object] of this.objects) {
          if (!(object instanceof THREE.Camera)) continue
          const visual = new StudioCameraVisual(object, id)
          this.cameraVisuals.set(id, visual)
          this.cameraHelpers.add(visual)
        }
        this.root.traverse((object) => {
          if (object instanceof THREE.Mesh) {
            object.castShadow = true
            object.receiveShadow = true
          }
        })
        this.applyTime(this.time)
        this.loadedSignature = signature
        this.publishTree()
        this.select(this.selectedId)
        // Show the first actual model, while preserving any view the user already adjusted.
        if (
          !this.initialViewFitted &&
          !this.viewNavigated &&
          !this.cameraId &&
          !this.selectedId &&
          studioSceneFocusBounds(this.root)
        ) {
          this.frameSelection()
          this.initialViewFitted = true
        }
      } catch (error) {
        disposeObject(root)
        if (!controller.signal.aborted) {
          this.assetSignature = ''
          this.callbacks.error(error instanceof Error ? error.message : '场景读取失败')
        }
      }
    } else {
      for (const entity of document.entities) {
        const object = this.objects.get(entity.id),
          rest = this.rest.get(entity.id),
          original = this.original.get(entity.id)
        if (!object || !rest || !original) continue
        rest.position.fromArray(entity.position)
        rest.quaternion.setFromEuler(new THREE.Euler(...entity.rotation))
        rest.scale.fromArray(entity.scale)
        this.animatedPose.delete(entity.id)
        original.name = entity.name
        original.visible = entity.visible
        original.color = entity.color
        original.fov = entity.fov
        if (object instanceof THREE.Mesh)
          for (const material of Array.isArray(object.material)
            ? object.material
            : [object.material]) {
            if (material instanceof THREE.MeshStandardMaterial) {
              material.color.set(entity.color)
              material.metalness = entity.metalness
              material.roughness = entity.roughness
            }
          }
        if (object instanceof THREE.Light) {
          object.color.set(entity.color)
          object.intensity = entity.intensity ?? 5
        }
        if (object instanceof THREE.PerspectiveCamera && entity.fov) {
          object.fov = entity.fov
          object.updateProjectionMatrix()
        }
      }
      this.applyTime(this.time)
      this.publishTree()
      this.select(this.selectedId)
    }
  }

  private applyOverrides() {
    for (const override of this.document?.overrides ?? []) {
      const object = this.objects.get(override.id),
        rest = this.rest.get(override.id)
      if (!object || !rest) continue
      object.name = override.name
      object.visible = override.visible
      object.position.add(new THREE.Vector3(...override.position).sub(rest.position))
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...override.rotation))
      object.quaternion.multiply(rest.quaternion.clone().invert().multiply(q))
      object.scale.multiply(new THREE.Vector3(...override.scale).divide(rest.scale))
      if (override.color && object instanceof THREE.Mesh)
        for (const material of Array.isArray(object.material) ? object.material : [object.material])
          if ('color' in material)
            (material as THREE.MeshStandardMaterial).color.set(override.color)
      if (override.fov && object instanceof THREE.PerspectiveCamera) {
        object.fov = override.fov
        object.updateProjectionMatrix()
      }
    }
  }
  private resetTransforms() {
    for (const [id, rest] of this.rest) {
      const pose = this.animatedPose.get(id) ?? rest
      const object = this.objects.get(id),
        original = this.original.get(id)
      if (!object) continue
      object.position.copy(pose.position)
      object.quaternion.copy(pose.quaternion)
      object.scale.copy(pose.scale)
      if (original) {
        object.visible = original.visible
        object.name = original.name
        if (original.color && object instanceof THREE.Mesh)
          for (const material of Array.isArray(object.material)
            ? object.material
            : [object.material]) {
            if ('color' in material)
              (material as THREE.MeshStandardMaterial).color.set(original.color)
          }
        if (original.fov && object instanceof THREE.PerspectiveCamera) {
          object.fov = original.fov
          object.updateProjectionMatrix()
        }
      }
    }
  }
  private applyTime(time: number) {
    if (!this.document || this.editing) return
    this.resetTransforms()
    this.mixers.forEach((mixer) => mixer.setTime(time))
    // AnimationMixer skips unchanged values. Keep the last unmodified pose so
    // sampling the same timestamp (pause, scrub, capture) cannot reset animation.
    for (const [id, object] of this.objects) {
      const pose = this.animatedPose.get(id)
      if (pose) {
        pose.position.copy(object.position)
        pose.quaternion.copy(object.quaternion)
        pose.scale.copy(object.scale)
      } else
        this.animatedPose.set(id, {
          position: object.position.clone(),
          quaternion: object.quaternion.clone(),
          scale: object.scale.clone(),
        })
    }
    this.applyOverrides()
    this.root.updateMatrixWorld(true)
    for (const track of this.document.actorTracks ?? []) {
      const actor = this.objects.get(track.actorId)
      if (!actor || actor instanceof THREE.Camera || actor instanceof THREE.Light) continue
      const pose = sampleActorTrack(track, time)
      actor.position.fromArray(pose.position)
      actor.rotation.y = pose.yaw
      // Built-in blocking stand-ins use simple gait; imported/generated skeletal
      // animation remains owned by its original AnimationMixer.
      const before = sampleActorTrack(track, Math.max(track.keys[0].time, time - 0.05))
      const after = sampleActorTrack(track, Math.min(track.keys.at(-1)!.time, time + 0.05))
      const speed =
        new THREE.Vector3(...before.position).distanceTo(new THREE.Vector3(...after.position)) / 0.1
      const swing = Math.sin(time * 9) * 0.45 * Math.min(1, speed)
      for (const [part, name, sign] of [
        [2, '左臂', 1],
        [3, '右臂', -1],
        [4, '左腿', -1],
        [5, '右腿', 1],
      ] as const) {
        const limb = this.objects.get(`${track.actorId}/${part}`)
        if (limb && limb.name === name) limb.rotation.x = swing * sign
      }
    }
    this.root.updateMatrixWorld(true)
    const subjectBounds = new Map<THREE.Object3D, THREE.Box3 | null>()
    const [width, height] = this.document.aspectRatio.split(':').map(Number)
    const sampledPaths = new Map<string, StudioCameraPath>()
    for (const candidate of [...this.document.paths].sort((a, b) => a.start - b.start)) {
      if (!sampledPaths.has(candidate.cameraId) || candidate.start <= time)
        sampledPaths.set(candidate.cameraId, candidate)
    }
    for (const path of sampledPaths.values()) {
      const camera = this.objects.get(path.cameraId)
      if (!(camera instanceof THREE.Camera)) continue
      const subject = path.targetId ? this.objects.get(path.targetId) : undefined
      if (
        path.tracking === 'follow' &&
        (!subject || subject instanceof THREE.Camera || subject instanceof THREE.Light)
      ) {
        if (!this.reportedTrackingErrors.has(path.id)) {
          this.reportedTrackingErrors.add(path.id)
          this.callbacks.error(`跟拍目标不存在或不可用：${path.targetId ?? path.name}`)
        }
        continue
      }
      const target = subject?.getWorldPosition(new THREE.Vector3()).toArray() as
        | StudioVector
        | undefined
      const frame = sampleCameraPath(
        path,
        time,
        target,
        subject?.getWorldQuaternion(new THREE.Quaternion()),
      )
      let position = new THREE.Vector3(...frame.position)
      let aim = new THREE.Vector3(...frame.lookAt)
      if (subject && camera instanceof THREE.PerspectiveCamera) {
        if (!subjectBounds.has(subject)) subjectBounds.set(subject, studioFocusBounds(subject))
        let bounds = subjectBounds.get(subject)
        if (bounds) {
          const authoredPosition = position.clone()
          if (path.shotSize) {
            bounds = bounds.clone()
            const size = bounds.getSize(new THREE.Vector3())
            const fraction = path.shotSize === 'close' ? 0.25 : path.shotSize === 'medium' ? 0.6 : 1
            bounds.min.y = bounds.max.y - size.y * fraction
            // A close shot frames the upper body, rather than fitting arms/legs.
            if (fraction < 1) {
              const center = bounds.getCenter(new THREE.Vector3())
              bounds.min.x = center.x - (size.x * fraction) / 2
              bounds.max.x = center.x + (size.x * fraction) / 2
              bounds.min.z = center.z - (size.z * fraction) / 2
              bounds.max.z = center.z + (size.z * fraction) / 2
            }
            const center = bounds.getCenter(new THREE.Vector3())
            const direction = position.clone().sub(center)
            if (direction.lengthSq() < 1e-8) direction.set(0, 0.2, -1)
            if (path.height) {
              direction.y =
                Math.hypot(direction.x, direction.z) *
                (path.height === 'high' ? 0.6 : path.height === 'low' ? -0.25 : 0)
            }
            // Start near the subject; the same bounds solver determines distance
            // from FOV, aspect ratio and the requested body region.
            position = center.clone().add(direction.normalize().multiplyScalar(0.1))
            aim.copy(center)
          }
          // Legacy target binding aims at the visible body rather than its feet/pivot.
          if (path.tracking !== 'follow') bounds.getCenter(aim)
          const fit = frameTrackedSubject(
            bounds,
            camera,
            position,
            aim,
            width / height,
            THREE.MathUtils.degToRad(path.roll),
          )
          if (path.tracking === 'follow') position = fit.position
          else {
            position = authoredPosition
            if (path.shotSize) {
              const fitDistance = fit.position.distanceTo(fit.lookAt)
              const distance = Math.max(0.01, position.distanceTo(fit.lookAt))
              camera.fov = THREE.MathUtils.clamp(
                THREE.MathUtils.radToDeg(
                  2 *
                    Math.atan(
                      (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * fitDistance) / distance,
                    ),
                ),
                10,
                120,
              )
              camera.updateProjectionMatrix()
            }
          }
          // Fixed/rail cameras keep their authored position; only the aim tracks.
          aim = fit.lookAt
          if (camera.far < fit.far) {
            camera.far = fit.far
            camera.updateProjectionMatrix()
          }
        }
      }
      camera.position.copy(camera.parent ? camera.parent.worldToLocal(position) : position)
      camera.lookAt(aim)
      camera.rotateZ(THREE.MathUtils.degToRad(path.roll))
      camera.updateMatrixWorld(true)
    }
    this.root.updateMatrixWorld(true)
  }
  setPlayback(time: number, playing: boolean) {
    const changed = this.playing !== playing
    this.time = time
    this.playing = playing
    this.applyTime(time)
    if (changed) this.select(this.selectedId)
  }
  setPlaybackRate(rate: number) {
    if (Number.isFinite(rate)) this.playbackRate = THREE.MathUtils.clamp(rate, 0.25, 4)
  }
  select(id: string | null) {
    this.selectedId = id
    const object = id ? this.objects.get(id) : null
    if (object && !this.exporting && !this.playing) {
      this.transform.attach(object)
      this.updateCameraVisuals()
      this.selection.setFromObject(this.cameraVisuals.get(id!) ?? object)
      this.selection.visible = !(object instanceof THREE.Camera)
    } else {
      this.transform.detach()
      this.selection.visible = false
    }
  }
  setGrid(visible: boolean) {
    this.grid.visible = visible
  }
  setMode(mode: 'translate' | 'rotate' | 'scale') {
    this.transform.setMode(mode)
  }
  setCamera(id: string | null) {
    if (this.exporting) return
    if (id) this.viewNavigated = true
    if (id === 'top' && this.cameraId !== 'top')
      this.beforeTop = {
        position: this.orbit.position.clone(),
        quaternion: this.orbit.quaternion.clone(),
      }
    if (this.cameraId === 'top' && id !== 'top' && this.beforeTop) {
      this.orbit.position.copy(this.beforeTop.position)
      this.orbit.quaternion.copy(this.beforeTop.quaternion)
      this.beforeTop = null
    }
    this.cameraId = id
    this.controls.enabled = !id
    this.helpers.visible = !id || id === 'top'
    if (id === 'top') {
      this.orbit.position.set(0, 20, 0)
      this.orbit.up.set(0, 0, -1)
      this.orbit.lookAt(0, 0, 0)
    } else {
      this.orbit.up.set(0, 1, 0)
    }
  }
  private activeCamera(time = this.time): THREE.Camera {
    if (this.cameraId === 'timeline') {
      const shot = this.document && studioShotAt(this.document.shots, time, this.document.duration)
      const selected = shot ? this.objects.get(shot.cameraId) : null
      if (selected instanceof THREE.Camera) return selected
      const animated = new Set(
        this.animations.flatMap((clip) =>
          clip.tracks.map((track) => THREE.PropertyBinding.parseTrackName(track.name).nodeName),
        ),
      )
      const cameras = [...this.objects.values()].filter(
        (object): object is THREE.Camera => object instanceof THREE.Camera,
      )
      return cameras.find((camera) => animated.has(camera.uuid)) ?? cameras[0] ?? this.orbit
    }
    const candidate = this.cameraId ? this.objects.get(this.cameraId) : null
    return candidate instanceof THREE.Camera ? candidate : this.orbit
  }
  actorGroundPoint(id: string, x: number, y: number): StudioVector | null {
    const object = this.objects.get(id)
    if (!object) return null
    const world = this.groundPoint(x, y, object.getWorldPosition(new THREE.Vector3()).y)
    if (!world) return null
    const point = new THREE.Vector3(...world)
    return (object.parent ? object.parent.worldToLocal(point) : point).toArray() as StudioVector
  }
  groundPoint(clientX: number, clientY: number, height = 2): StudioVector | null {
    const bounds = this.renderer.domElement.getBoundingClientRect()
    const ray = new THREE.Raycaster()
    ray.setFromCamera(
      new THREE.Vector2(
        ((clientX - bounds.left) / bounds.width) * 2 - 1,
        (-(clientY - bounds.top) / bounds.height) * 2 + 1,
      ),
      this.activeCamera(),
    )
    const point = ray.ray.intersectPlane(
      new THREE.Plane(new THREE.Vector3(0, 1, 0), -height),
      new THREE.Vector3(),
    )
    return point ? (point.toArray() as StudioVector) : null
  }
  frameSelection() {
    if (this.exporting || this.editing) return
    this.updateCameraVisuals()
    const selected = this.selectedId ? this.objects.get(this.selectedId) : null
    // Environment selections frame the scene's content, not the outside of its sky enclosure.
    const object = selected && !isStudioBackdrop(selected) ? selected : this.root
    let box: THREE.Box3 | null
    if (object instanceof THREE.Camera || object instanceof THREE.Light) {
      const center = object.getWorldPosition(new THREE.Vector3())
      box = new THREE.Box3().setFromCenterAndSize(center, new THREE.Vector3(5, 5, 5))
    } else {
      const sceneSelection =
        object === this.root ||
        (object.parent === this.root &&
          !object.userData.studioEntityId &&
          !(object instanceof THREE.Mesh))
      box = sceneSelection ? studioSceneFocusBounds(object) : studioFocusBounds(object)
    }
    if (!box) return
    this.setCamera(null)
    const frame = fitStudioBounds(box, this.orbit, this.controls.target)
    this.orbit.far = Math.max(this.orbit.far, frame.far)
    this.orbit.updateProjectionMatrix()
    this.controls.target.copy(frame.center)
    this.orbit.position.copy(frame.position)
    this.controls.update()
  }
  readItem(id: string): StudioTreeItem | null {
    const object = this.objects.get(id)
    if (!object) return null
    const material =
      object instanceof THREE.Mesh
        ? Array.isArray(object.material)
          ? object.material[0]
          : object.material
        : null
    let depth = 0,
      parent = object.parent
    while (parent && parent !== this.root) {
      depth++
      parent = parent.parent
    }
    return {
      id,
      parentId: object.parent && object.parent !== this.root ? this.idOf(object.parent) : undefined,
      kind:
        object instanceof THREE.Camera
          ? 'camera'
          : object instanceof THREE.Light
            ? 'light'
            : object instanceof THREE.Mesh
              ? 'mesh'
              : 'group',
      name: object.name || id,
      position: object.position.toArray(),
      rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
      scale: object.scale.toArray(),
      visible: object.visible,
      depth,
      ...(material && 'color' in material
        ? { color: `#${(material as THREE.MeshStandardMaterial).color.getHexString()}` }
        : {}),
      ...(object instanceof THREE.PerspectiveCamera ? { fov: object.fov } : {}),
    }
  }
  private publishTree() {
    this.callbacks.tree([...this.objects.keys()].map((id) => this.readItem(id)!).filter(Boolean))
  }
  private updateCameraVisuals() {
    for (const [id, visual] of this.cameraVisuals)
      visual.sync(id === this.selectedId, this.orbit, this.host.clientHeight)
  }
  setCameraPreview(host: HTMLElement | null) {
    this.cameraPreview = host
  }
  private renderCameraPreview() {
    const camera = this.selectedId ? this.objects.get(this.selectedId) : null,
      preview = this.cameraPreview
    if (!(camera instanceof THREE.Camera) || !preview || preview.hidden || this.exporting) return
    const bounds = preview.getBoundingClientRect(),
      host = this.host.getBoundingClientRect(),
      width = bounds.width - 2,
      height = bounds.height - 2
    if (width <= 0 || height <= 0) return
    const viewport = this.renderer.getViewport(new THREE.Vector4()),
      scissor = this.renderer.getScissor(new THREE.Vector4()),
      scissorTest = this.renderer.getScissorTest(),
      helpersVisible = this.helpers.visible,
      aspect = camera instanceof THREE.PerspectiveCamera ? camera.aspect : null
    try {
      this.helpers.visible = false
      // Render the live pose, including an in-progress TransformControls drag.
      // Do not resample animation here: it would overwrite that unsaved pose.
      camera.updateWorldMatrix(true, false)
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.aspect = width / height
        camera.updateProjectionMatrix()
      }
      this.renderer.setViewport(
        bounds.left - host.left + 1,
        host.bottom - bounds.bottom + 1,
        width,
        height,
      )
      this.renderer.setScissor(
        bounds.left - host.left + 1,
        host.bottom - bounds.bottom + 1,
        width,
        height,
      )
      this.renderer.setScissorTest(true)
      this.renderer.render(this.scene, camera)
    } finally {
      this.helpers.visible = helpersVisible
      if (camera instanceof THREE.PerspectiveCamera && aspect !== null) {
        camera.aspect = aspect
        camera.updateProjectionMatrix()
      }
      this.renderer.setViewport(viewport)
      this.renderer.setScissor(scissor)
      this.renderer.setScissorTest(scissorTest)
    }
  }
  private render() {
    const width = this.host.clientWidth,
      height = this.host.clientHeight
    if (!width || !height) return
    const camera = this.activeCamera(),
      ratio =
        Number(this.document?.aspectRatio.split(':')[0] ?? 16) /
        Number(this.document?.aspectRatio.split(':')[1] ?? 9)
    this.renderer.setScissorTest(false)
    this.renderer.setViewport(0, 0, width, height)
    this.renderer.clear()
    if (camera !== this.orbit) {
      const w = Math.min(width, height * ratio),
        h = w / ratio
      this.renderer.setViewport((width - w) / 2, (height - h) / 2, w, h)
      this.renderer.setScissor((width - w) / 2, (height - h) / 2, w, h)
      this.renderer.setScissorTest(true)
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.aspect = ratio
        camera.updateProjectionMatrix()
      }
    }
    this.renderer.render(this.scene, camera)
    this.renderer.setScissorTest(false)
    this.renderCameraPreview()
  }
  private tick = (now: number) => {
    if (this.disposed) return
    const delta = Math.min((now - (this.lastFrame || now)) / 1000, 0.1)
    this.lastFrame = now
    if (!this.exporting) {
      if (this.playing && this.document && !this.editing)
        this.time = (this.time + delta * this.playbackRate) % this.document.duration
      if (!this.editing) this.applyTime(this.time)
      this.controls.update()
      this.updateCameraVisuals()
      if (this.selection.visible) this.selection.update()
      this.render()
      if (this.playing && now - this.lastTimeUpdate > 100) {
        this.lastTimeUpdate = now
        this.callbacks.time(this.time)
      }
    }
    this.frame = requestAnimationFrame(this.tick)
  }
  captureCanvas(width = 1920, time = this.time, cut = false): HTMLCanvasElement {
    const ratio =
      Number(this.document?.aspectRatio.split(':')[0] ?? 16) /
      Number(this.document?.aspectRatio.split(':')[1] ?? 9)
    const height = Math.max(2, 2 * Math.round(width / ratio / 2)),
      result = document.createElement('canvas')
    result.width = width
    result.height = height
    const context = result.getContext('2d')
    if (!context) throw new Error('无法创建导出画面')
    const oldSize = this.renderer.getSize(new THREE.Vector2()),
      oldRatio = this.renderer.getPixelRatio(),
      cutCamera =
        cut && this.document
          ? this.objects.get(
              studioShotAt(this.document.shots, time, this.document.duration)?.cameraId ?? '',
            )
          : null,
      camera = cutCamera instanceof THREE.Camera ? cutCamera : this.activeCamera(time)
    const oldAspect = camera instanceof THREE.PerspectiveCamera ? camera.aspect : null
    const helperVisible = this.helpers.visible
    try {
      this.helpers.visible = false
      this.applyTime(time)
      this.renderer.setPixelRatio(1)
      this.renderer.setSize(width, height, false)
      if (camera instanceof THREE.PerspectiveCamera) {
        camera.aspect = ratio
        camera.updateProjectionMatrix()
      }
      this.renderer.setViewport(0, 0, width, height)
      this.renderer.setScissorTest(false)
      this.renderer.render(this.scene, camera)
      context.drawImage(this.renderer.domElement, 0, 0)
    } finally {
      this.helpers.visible = helperVisible
      this.renderer.setPixelRatio(oldRatio)
      this.renderer.setSize(oldSize.x, oldSize.y, false)
      if (camera instanceof THREE.PerspectiveCamera && oldAspect !== null) {
        camera.aspect = oldAspect
        camera.updateProjectionMatrix()
      }
      this.applyTime(this.time)
    }
    return result
  }
  async capture(): Promise<Blob> {
    return new Promise((resolve, reject) =>
      this.captureCanvas().toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error(studioMessages.screenshotFailed))),
        'image/png',
      ),
    )
  }
  async exportGLB(signal?: AbortSignal): Promise<Blob> {
    if (!this.document) throw new Error('场景尚未载入')
    this.exporting = true
    try {
      this.applyTime(0)
      const cameras = [
        ...new Set([
          ...this.document.paths.map((path) => path.cameraId),
          ...(this.document.actorTracks ?? []).flatMap((track) => [
            track.actorId,
            ...[2, 3, 4, 5].map((part) => `${track.actorId}/${part}`),
          ]),
        ]),
      ]
        .map((id) => this.objects.get(id))
        .filter((camera): camera is THREE.Object3D => !!camera)
      const cameraIds = new Set(cameras.map((camera) => camera.uuid))
      const clips = this.animations
        .map((clip) => {
          const clone = clip.clone()
          clone.tracks = clone.tracks.filter((track) => {
            const binding = THREE.PropertyBinding.parseTrackName(track.name)
            return (
              !cameraIds.has(binding.nodeName) ||
              !['position', 'quaternion'].includes(binding.propertyName)
            )
          })
          return clone
        })
        .filter((clip) => clip.tracks.length)
      if (cameras.length) {
        const tracks: THREE.KeyframeTrack[] = [],
          times: number[] = []
        const positions = cameras.map(() => [] as number[]),
          quaternions = cameras.map(() => [] as number[])
        const frames = Math.ceil(this.document.duration * 30)
        for (let i = 0; i <= frames; i++) {
          signal?.throwIfAborted()
          const time = (i / frames) * this.document.duration
          times.push(time)
          this.applyTime(time)
          cameras.forEach((camera, index) => {
            positions[index].push(...camera.position)
            quaternions[index].push(...camera.quaternion)
          })
          if (i % 60 === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0))
        }
        cameras.forEach((camera, index) =>
          tracks.push(
            new THREE.VectorKeyframeTrack(`${camera.uuid}.position`, times, positions[index]),
            new THREE.QuaternionKeyframeTrack(
              `${camera.uuid}.quaternion`,
              times,
              quaternions[index],
            ),
          ),
        )
        clips.push(new THREE.AnimationClip('排戏与运镜', this.document.duration, tracks))
      }
      this.applyTime(0)
      const scene = new THREE.Scene()
      scene.children.push(this.root)
      const bytes = await new GLTFExporter().parseAsync(scene, {
        binary: true,
        animations: clips,
        onlyVisible: false,
        trs: true,
      })
      signal?.throwIfAborted()
      return new Blob([bytes as ArrayBuffer], { type: 'model/gltf-binary' })
    } finally {
      this.exporting = false
      this.applyTime(this.time)
    }
  }
  async exportVideo(
    format: 'mp4' | 'webm',
    signal: AbortSignal,
    progress: (value: number) => void,
  ): Promise<Blob> {
    if (!this.document) throw new Error('场景尚未载入')
    const width = 1280
    const canvas = this.captureCanvas(width)
    const context = canvas.getContext('2d')!
    this.exporting = true
    try {
      return await encodeCanvasFrames({
        canvas,
        format,
        fragmentedMp4: true,
        duration: Math.ceil(this.document.duration * 30) / 30,
        fps: 30,
        signal,
        onProgress: progress,
        drawFrame: async (time) => {
          context.drawImage(this.captureCanvas(width, time, true), 0, 0)
          await new Promise<void>((resolve) => setTimeout(resolve, 0))
        },
      })
    } finally {
      this.exporting = false
      this.applyTime(this.time)
    }
  }
  dispose() {
    this.disposed = true
    this.cameraPreview = null
    this.generation++
    this.controller?.abort()
    cancelAnimationFrame(this.frame)
    this.resize.disconnect()
    this.controls.dispose()
    this.transform.dispose()
    this.draco.dispose()
    this.cameraVisuals.forEach((visual) => visual.dispose())
    this.cameraHelpers.clear()
    this.cameraVisuals.clear()
    this.renderer.domElement.removeEventListener('pointerdown', this.pointerDown)
    this.renderer.domElement.removeEventListener('pointerup', this.pointerUp)
    this.renderer.domElement.removeEventListener('webglcontextlost', this.contextLost)
    disposeObject(this.scene)
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
