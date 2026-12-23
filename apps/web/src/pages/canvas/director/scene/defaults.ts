import type { DirectorDeskProject, DirectorDeskNodeDocument } from '@/types/director'
const DEFAULT_CAMERA_POSITION: [number, number, number] = [0, 1.25, 4.4]
const getDirectorCameraLookAtRotation = () =>
  [-Math.atan2(0.25, 4.4), 0, 0] as [number, number, number]
export function createDefaultDirectorProject(): DirectorDeskProject {
  return {
    scene: {
      scale: 1,
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      backgroundColor: '#101010',
      panoramaRotation: 0,
      panoramaRadius: 60,
      labelsVisible: true,
      gridVisible: true,
      groundVisible: true,
    },
    objects: [
      {
        id: 'camera-1',
        kind: 'camera',
        name: '机位1',
        position: DEFAULT_CAMERA_POSITION,
        rotation: getDirectorCameraLookAtRotation(),
        scale: [1, 1, 1],
        color: '#60a5fa',
        fov: 50,
        lookAtTargetId: 'character-a',
      },
      {
        id: 'character-a',
        kind: 'character',
        name: '角色A',
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        color: '#4F8EF7',
        characterModelId: 'ue4-mannequin',
        characterBodyType: 'mannequin',
        characterPoseId: 'standing',
        characterActionId: 'none',
      },
    ],
    activeCameraId: 'camera-1',
    aspectRatio: 'auto',
    cameraShots: [],
    timelineDuration: 5,
    cameraPaths: [],
    cameraTimeline: { tracks: [] },
  }
}

export function createDefaultDirectorDocument(): DirectorDeskNodeDocument {
  return {
    schemaVersion: 1,
    project: createDefaultDirectorProject(),
    updatedAt: new Date().toISOString(),
  }
}
