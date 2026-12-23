import { useFrame } from '@react-three/fiber'
import { PerspectiveCamera } from 'three'
import { useDirectorDeskSessionStore as session } from '@/pages/canvas/director/store/director-session'
import { getDirectorTimelineDuration } from '@/pages/canvas/director/utils/camera-motion-timeline'
import { getDirectorObjectLookAtPosition } from '@/pages/canvas/director/utils/camera-look-at'
import { sampleDirectorObject } from '@/pages/canvas/director/utils/property-animation'

export function DirectorAnimatedCamera({ previewCameraId }: { previewCameraId?: string }) {
  useFrame(({ camera }) => {
    const s = session.getState()
    if (!s.project || !(camera instanceof PerspectiveCamera)) return
    if (!previewCameraId && !s.videoExporting && s.viewMode !== 'camera') return
    const id = previewCameraId ?? s.videoFrame?.cameraId ?? s.project.activeCameraId
    const object = s.project.objects.find((o) => o.id === id)
    if (!object) return
    const target = s.project.objects.find((o) => o.id === object.lookAtTargetId)
    if (!object.animation && !target?.animation) return
    const time = s.motionProgress * getDirectorTimelineDuration(s.project)
    const pose = sampleDirectorObject(object, time)
    const anim = object.animation
    if (anim?.positionX) camera.position.x = pose.position[0]
    if (anim?.positionY) camera.position.y = pose.position[1]
    if (anim?.positionZ) camera.position.z = pose.position[2]
    if (target)
      camera.lookAt(...getDirectorObjectLookAtPosition(sampleDirectorObject(target, time)))
    else if (pose.lookAtPosition) camera.lookAt(...pose.lookAtPosition)
    if (anim?.rotationX) camera.rotation.x = pose.rotation[0]
    if (anim?.rotationY) camera.rotation.y = pose.rotation[1]
    if (anim?.rotationZ) camera.rotation.z = pose.rotation[2]
    if (anim?.fov && pose.fov !== undefined && pose.fov !== camera.fov) {
      camera.fov = pose.fov
      camera.updateProjectionMatrix()
    }
  })
  return null
}
