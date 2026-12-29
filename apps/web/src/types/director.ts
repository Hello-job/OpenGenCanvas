import type { components } from '@opengencanvas/contracts'
export type DirectorConversation = components['schemas']['DirectorConversation']
export type DirectorConversationTurn = components['schemas']['DirectorConversationTurn']
export type DirectorVector3 = components['schemas']['DirectorVector3']
export type DirectorObjectKind = components['schemas']['DirectorObjectKind']
export type DirectorPropModelId = components['schemas']['DirectorPropModelId']
export type DirectorCharacterModelId = components['schemas']['DirectorCharacterModelId']
export type DirectorCharacterBodyType = components['schemas']['DirectorCharacterBodyType']
export type DirectorCharacterPoseId = components['schemas']['DirectorCharacterPoseId']
export type DirectorCharacterActionId = components['schemas']['DirectorCharacterActionId']
export type DirectorRouteInterpolation = components['schemas']['DirectorRouteInterpolation']
export type DirectorRouteSpeedMode = components['schemas']['DirectorRouteSpeedMode']
export type DirectorRoutePointBehavior = components['schemas']['DirectorRoutePointBehavior']
export type DirectorRouteFacingMode = components['schemas']['DirectorRouteFacingMode']
export type DirectorRouteHoldAction = components['schemas']['DirectorRouteHoldAction']
export type DirectorCharacterRoutePoint = components['schemas']['DirectorCharacterRoutePoint']
export type DirectorCharacterMotionPath = components['schemas']['DirectorCharacterMotionPath']
export type DirectorCameraPathEasing = components['schemas']['DirectorCameraPathEasing']
export type DirectorCameraPathTangentMode = components['schemas']['DirectorCameraPathTangentMode']
export type DirectorCameraPathPoint = components['schemas']['DirectorCameraPathPoint']
export type DirectorCameraPath = components['schemas']['DirectorCameraPath']
export type DirectorCameraTimelineClip = components['schemas']['DirectorCameraTimelineClip']
export type DirectorCameraTimelineTrack = components['schemas']['DirectorCameraTimelineTrack']
export type DirectorCameraTimeline = components['schemas']['DirectorCameraTimeline']
export type DirectorSceneObject = components['schemas']['DirectorSceneObject']
export type DirectorAspectRatio = components['schemas']['DirectorAspectRatio']
export type DirectorViewMode = components['schemas']['DirectorViewMode'] | 'plan'
export type DirectorTransformMode = components['schemas']['DirectorTransformMode']
export type PilotInput = components['schemas']['PilotInput']
export type DirectorStoredDocument = components['schemas']['DirectorDeskNodeDocument']
export type DirectorStoredProject = components['schemas']['DirectorDeskProject']
export type DirectorCameraShot = components['schemas']['DirectorCameraShot'] & {
  url: string
  previewUrl?: string
}
export type DirectorSceneSettings = components['schemas']['DirectorSceneSettings'] & {
  panoramaUrl?: string
}
export type DirectorDeskProject = Omit<DirectorStoredProject, 'scene' | 'cameraShots'> & {
  scene: DirectorSceneSettings
  cameraShots?: DirectorCameraShot[]
}
export type DirectorDeskNodeDocument = Omit<DirectorStoredDocument, 'project'> & {
  project: DirectorDeskProject
}
