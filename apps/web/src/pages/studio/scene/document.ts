import { studioMessages } from '@/i18n/messages/studio'
import type { StudioCameraPath, StudioDocument, StudioEntity, StudioVector } from '@/types/studio'

export function emptyStudioDocument(): StudioDocument {
  return {
    version: 1,
    source: '',
    aspectRatio: '16:9',
    duration: 10,
    background: '#202124',
    environmentIntensity: 1,
    entities: [],
    overrides: [],
    paths: [],
    shots: [],
    outputIds: [],
  }
}

export function studioEntity(kind: StudioEntity['kind']): StudioEntity {
  const labels: Record<StudioEntity['kind'], string> = {
    box: studioMessages.cube,
    sphere: studioMessages.sphere,
    cylinder: studioMessages.cylinder,
    cone: studioMessages.cone,
    plane: studioMessages.plane,
    torus: studioMessages.torus,
    group: studioMessages.group,
    camera: '机位',
    light: '灯光',
    model: '模型',
  }
  return {
    id: crypto.randomUUID(),
    kind,
    name: labels[kind],
    position: kind === 'camera' ? [4, 3, 6] : kind === 'light' ? [3, 5, 3] : [0, 0.5, 0],
    rotation: kind === 'camera' ? [-0.36, 0.59, 0.2] : [0, 0, 0],
    scale: [1, 1, 1],
    color: '#c4c4c4',
    visible: true,
    roughness: 0.6,
    metalness: 0,
    ...(kind === 'camera' ? { fov: 45 } : {}),
    ...(kind === 'light' ? { intensity: 5, lightType: 'point' as const } : {}),
  }
}

export function cameraPath(
  cameraId: string,
  origin: StudioVector,
  lookAt: StudioVector,
  duration: number,
  preset: 'orbit' | 'dolly' | 'crane' | 'draw',
): StudioCameraPath {
  const radius = Math.max(Math.hypot(origin[0] - lookAt[0], origin[2] - lookAt[2]), 3)
  const angle = Math.atan2(origin[2] - lookAt[2], origin[0] - lookAt[0])
  const points: StudioVector[] =
    preset === 'orbit'
      ? Array.from({ length: 9 }, (_, i) => [
          lookAt[0] + Math.cos(angle + (i / 8) * Math.PI * 2) * radius,
          origin[1],
          lookAt[2] + Math.sin(angle + (i / 8) * Math.PI * 2) * radius,
        ])
      : preset === 'crane'
        ? [origin, [origin[0], origin[1] + 2, origin[2]], [origin[0], origin[1] + 5, origin[2]]]
        : [
            origin,
            [origin[0] * 0.6 + lookAt[0] * 0.4, origin[1], origin[2] * 0.6 + lookAt[2] * 0.4],
          ]
  return {
    id: crypto.randomUUID(),
    name:
      preset === 'orbit'
        ? '环绕'
        : preset === 'crane'
          ? '升降'
          : preset === 'draw'
            ? '手绘路径'
            : '推进',
    cameraId,
    points,
    lookAt,
    start: 0,
    duration,
    easing: 'ease-in-out',
    closed: preset === 'orbit',
    roll: 0,
  }
}

export const demoStudioSource = `const scene = new THREE.Scene()
const material = new THREE.MeshStandardMaterial({color: '#b9b9b9', roughness: .6})
const stage = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, .25, 48), material)
stage.position.y = -.125; stage.name = '展台'; stage.userData.studioId = 'stage'; scene.add(stage)
const bottle = new THREE.Group(); bottle.name = '香水瓶'; bottle.userData.studioId = 'bottle'
const body = new THREE.Mesh(new THREE.BoxGeometry(.8, 1.2, .5), new THREE.MeshPhysicalMaterial({color:'#d9c6a2', metalness:.15, roughness:.15}))
body.position.y = .6; bottle.add(body)
const cap = new THREE.Mesh(new THREE.BoxGeometry(.5, .3, .4), new THREE.MeshStandardMaterial({color:'#303030', metalness:.6, roughness:.3}))
cap.position.y = 1.35; bottle.add(cap); scene.add(bottle)
const camera = new THREE.PerspectiveCamera(45, 16/9, .01, 100)
camera.name = '主机位'; camera.userData.studioId = 'camera'; scene.add(camera)
const times = [], positions = [], quaternions = []
for (let i=0; i<=180; i++) { const t=i/180*10, a=i/180*Math.PI*2; camera.position.set(Math.sin(a)*5, 2.5, Math.cos(a)*5); camera.lookAt(0,.7,0); times.push(t); positions.push(...camera.position); quaternions.push(...camera.quaternion) }
const clips = [new THREE.AnimationClip('环绕',10,[new THREE.VectorKeyframeTrack('主机位.position',times,positions), new THREE.QuaternionKeyframeTrack('主机位.quaternion',times,quaternions)])]
return {scene, animations:clips}`

/** A lightweight blocking stand-in assembled from existing editable primitives. */
export function studioActor(): StudioEntity[] {
  const root = {
    ...studioEntity('group'),
    name: studioMessages.actor,
    position: [0, 0, 0] as StudioVector,
  }
  const part = (
    name: string,
    kind: StudioEntity['kind'],
    position: StudioVector,
    scale: StudioVector,
  ): StudioEntity => ({
    ...studioEntity(kind),
    id: `${root.id}/${['头部', '身体', '左臂', '右臂', '左腿', '右腿'].indexOf(name)}`,
    parentId: root.id,
    name,
    position,
    scale,
  })
  return [
    root,
    part('头部', 'sphere', [0, 1.61, 0], [0.36, 0.36, 0.36]),
    part('身体', 'box', [0, 1.14, 0], [0.48, 0.6, 0.28]),
    part('左臂', 'box', [-0.34, 1.08, 0], [0.16, 0.65, 0.16]),
    part('右臂', 'box', [0.34, 1.08, 0], [0.16, 0.65, 0.16]),
    part('左腿', 'box', [-0.14, 0.42, 0], [0.2, 0.82, 0.22]),
    part('右腿', 'box', [0.14, 0.42, 0], [0.2, 0.82, 0.22]),
  ]
}
