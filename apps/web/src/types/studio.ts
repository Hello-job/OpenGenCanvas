import type { components } from '@opengencanvas/contracts'

export type StudioSceneResponse = components['schemas']['StudioSceneResponse']
export type StudioEditorContext = components['schemas']['StudioEditorContext']

export type StudioDocument = components['schemas']['StudioDocument']
export type StudioProject = components['schemas']['StudioProject']
export type StudioSummary = components['schemas']['StudioSummary']
export type StudioAsset = components['schemas']['StudioAsset']
export type StudioDetail = components['schemas']['StudioDetail']
export type StudioSaveInput = components['schemas']['StudioSaveInput']
export type StudioEntity = components['schemas']['StudioEntity']
export type StudioOverride = components['schemas']['StudioOverride']
export type StudioCameraPath = components['schemas']['StudioCameraPath']
export type StudioShot = components['schemas']['StudioShot']
export type StudioTransform = components['schemas']['StudioTransform']
export type StudioBuildResult = components['schemas']['StudioBuildResult']
export type StudioConversation = components['schemas']['StudioConversation']
export type StudioVector = components['schemas']['DirectorVector3']

// Runtime-only projection, never sent as an independent writable scene.
export type StudioTreeItem = StudioTransform & {
  id: string
  parentId?: string
  kind: string
  name: string
  color?: string
  fov?: number
  visible: boolean
  depth: number
}

export type StudioActorTrack = components['schemas']['StudioActorTrack']
export type StudioActorKey = components['schemas']['StudioActorKey']
