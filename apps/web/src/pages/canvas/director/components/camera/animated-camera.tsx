import { useFrame } from '@react-three/fiber'
import { PerspectiveCamera } from 'three'
import { useDirectorDeskSessionStore as session } from '../../store/director-session'
import { getDirectorTimelineDuration } from '../../utils/camera-motion-timeline'
import { getDirectorSceneCameraRotation, cameraToWorld } from '../../utils/camera-transform'
import { sampleDirectorObject } from '../../utils/property-animation'

export function DirectorAnimatedCamera({ previewCameraId }: { previewCameraId?: string }) {
  useFrame(({ camera, scene }) => {
    const s = session.getState()
    if (!s.project || !(camera instanceof PerspectiveCamera)) return
    if (!previewCameraId && !s.videoExporting && s.viewMode !== 'camera') return
    const id = previewCameraId ?? s.videoFrame?.cameraId ?? s.project.activeCameraId
    const object = s.project.objects.find((o) => o.id === id)
    if (!object) return
    const draft = previewCameraId || s.videoExporting ? null : s.cameraViewDraft
    const rig = draft ? { ...object, ...draft } : object
    const target = rig.lookAtTargetId
      ? s.project.objects.find((o) => o.id === rig.lookAtTargetId)
      : undefined
    if (!rig.animation && !target?.animation && !target?.motionPath?.keyframes.length) return
    const time = s.motionProgress * getDirectorTimelineDuration(s.project)
    const sampled = sampleDirectorObject(rig, time)
    const pose = draft ? { ...sampled, ...draft } : sampled
    let rotation = pose.rotation
    if (target) {
      // Scene objects sample their routes before this frame. Aim in their local space.
      const group = scene.getObjectByName('director-object-' + target.id)
      const current = group
        ? { ...target, position: group.position.toArray(), scale: group.scale.toArray() }
        : sampleDirectorObject(target, time)
      rotation = getDirectorSceneCameraRotation(pose, [current])
      if (rig.animation?.rotationX) rotation[0] = pose.rotation[0]
      if (rig.animation?.rotationY) rotation[1] = pose.rotation[1]
    }
    const transform = cameraToWorld(
      { position: pose.position, rotation, fov: pose.fov ?? 50 },
      s.project.scene,
    )
    camera.position.fromArray(transform.position)
    camera.rotation.set(...transform.rotation, 'YXZ')
    if (transform.fov !== camera.fov) {
      camera.fov = transform.fov
      camera.updateProjectionMatrix()
    }
    camera.updateMatrixWorld()
  })
  return null
}
