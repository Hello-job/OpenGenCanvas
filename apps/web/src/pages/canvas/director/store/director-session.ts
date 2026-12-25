import { getDirectorSceneCameraRotation } from '../utils/camera-transform'
import { editDirectorObject, propertyTime } from '@/pages/canvas/director/utils/property-animation'
import type { DirectorVideoFrame } from '@/pages/canvas/director/rendering/capture'
import { createId } from '@/pages/canvas/director/scene/id'
import { create } from 'zustand'

import { cloneDirectorProject } from '@/pages/canvas/director/scene/project'
import type {
  DirectorAspectRatio,
  DirectorCharacterBodyType,
  DirectorCharacterMotionPath,
  DirectorCharacterModelId,
  DirectorCharacterRoutePoint,
  DirectorCameraPath,
  DirectorCameraShot,
  DirectorCameraPathPoint,
  DirectorDeskProject,
  DirectorSceneObject,
  DirectorSceneSettings,
  DirectorPropModelId,
  DirectorTransformMode,
  DirectorViewMode,
  DirectorVector3,
} from '@/types/director'
import {
  DEFAULT_DIRECTOR_VIEW_SNAPSHOT,
  resolveDirectorCameraPreset,
  type DirectorCameraPresetId,
  type DirectorCameraSnapshot,
} from '@/pages/canvas/director/presets/camera-presets'
import {
  addCharacterRoutePointMutation,
  insertCharacterRoutePointMutation,
  moveCharacterRouteMutation,
  removeCharacterRoutePointMutation,
  replaceCharacterRoutePointsMutation,
  updateCharacterMotionPathMutation,
  updateCharacterRoutePointMutation,
} from '@/pages/canvas/director/utils/character-route-mutations'
import { getNextDirectorCharacterColor } from '@/pages/canvas/director/utils/character-colors'
import {
  getDirectorCharacterCrowdOffset,
  getDirectorCharacterCrowdPositions,
  moveDirectorCharacterCrowd,
  normalizeDirectorCharacterCrowdInput,
  type DirectorCharacterCrowdInput,
} from '@/pages/canvas/director/utils/character-crowd'
import { getDirectorPropModel } from '@/pages/canvas/director/model-library/prop-models'
import {
  appendDirectorCameraPath,
  moveDirectorCameraPathMutation,
  removeDirectorCameraPathMutation,
  removeDirectorCameraTimelineClipMutation,
  updateDirectorCameraPathMutation,
  updateDirectorCameraPathPointMutation,
  updateDirectorCameraTimelineClipMutation,
} from '@/pages/canvas/director/utils/camera-motion-mutations'
import {
  createDirectorCameraPathPoints,
  createDirectorCameraPresetPath,
} from '@/pages/canvas/director/utils/camera-path-creation'
import { getDirectorTimelineDuration } from '@/pages/canvas/director/utils/camera-motion-timeline'
import { normalizeCharacterMotionPath, sampleCharacterRoute } from '../utils/character-route'
import {
  getDirectorCharacterMotionProgress,
  getDirectorCharacterMotionRange,
} from '@/pages/canvas/director/utils/character-motion-timeline'
import type { DirectorCameraMotionPresetId } from '@/pages/canvas/director/presets/camera-motion-presets'
import {
  DEFAULT_DIRECTOR_CAMERA_LOOK_AT_POSITION,
  getDirectorCameraForwardTarget,
  getDirectorObjectLookAtPosition,
} from '@/pages/canvas/director/utils/camera-look-at'

type DirectorCameraPathDraft = {
  mode: 'manual' | 'preset'
  presetId?: DirectorCameraMotionPresetId
  focusObjectId?: string
  points: DirectorVector3[]
  height: number
}

type DirectorCameraPathDrawingOptions = {
  focusObjectId?: string
  presetId?: DirectorCameraMotionPresetId
}

type DirectorCharacterPathDraft = {
  characterId: string
  points: DirectorVector3[]
  height: number
}

type DirectorCameraPathHandle = 'look-at' | 'pivot'
export type DirectorCharacterInspectorTab = 'properties' | 'pose' | 'action'

type CameraViewPatch = Partial<
  Pick<
    DirectorSceneObject,
    'position' | 'rotation' | 'fov' | 'framing' | 'lookAtTargetId' | 'lookAtPosition'
  >
>

type DirectorDeskSessionState = {
  cameraViewDraft: CameraViewPatch | null
  previewCameraEdit: (id: string, patch: CameraViewPatch) => void
  resetCameraView: () => void
  saveCameraView: () => void

  editable: boolean
  history: DirectorHistory
  setHistoryGesture: (active: boolean) => void
  undo: () => void
  redo: () => void
  activeNodeId: string | null
  project: DirectorDeskProject | null
  selectedObjectId: string | null
  selectedCrowdId: string | null
  selectedRoutePointId: string | null
  selectedCharacterPathId: string | null
  selectedCameraPathId: string | null
  selectedCameraPathPointId: string | null
  selectedCameraPathHandle: DirectorCameraPathHandle | null
  selectedTimelineClipId: string | null
  characterInspectorTab: DirectorCharacterInspectorTab
  timelineOpen: boolean
  cameraPathPickerOpen: boolean
  cameraPathDraft: DirectorCameraPathDraft | null
  characterPathDraft: DirectorCharacterPathDraft | null
  viewMode: DirectorViewMode
  transformMode: DirectorTransformMode
  motionPlaying: boolean
  motionProgress: number
  motionLoop: boolean
  videoExporting: boolean
  videoFrame: DirectorVideoFrame | null
  dirty: boolean
  directorViewSnapshot: DirectorCameraSnapshot
  open: (nodeId: string, project: DirectorDeskProject) => void
  close: () => void
  setSelectedObjectId: (objectId: string | null) => void
  setCharacterInspectorTab: (tab: DirectorCharacterInspectorTab) => void
  selectCharacterCrowd: (crowdId: string) => void
  setViewMode: (mode: DirectorViewMode) => void
  setTransformMode: (mode: DirectorTransformMode) => void
  setAspectRatio: (aspectRatio: DirectorAspectRatio) => void
  updateScene: (patch: Partial<DirectorSceneSettings>) => void
  updateObject: (objectId: string, patch: Partial<DirectorSceneObject>) => void
  moveCharacterCrowd: (crowdId: string, pivot: DirectorVector3) => void
  addObject: (object: DirectorSceneObject) => void
  addCharacter: (
    modelId?: DirectorCharacterModelId,
    bodyType?: DirectorCharacterBodyType,
  ) => string | null
  addCharacterCrowd: (input: DirectorCharacterCrowdInput) => string[]
  addCamera: (presetId?: DirectorCameraPresetId) => string | null
  addProp: (modelId?: DirectorPropModelId) => string | null
  setDirectorViewSnapshot: (snapshot: DirectorCameraSnapshot) => void
  addCameraShot: (shot: DirectorCameraShot) => void
  removeCameraShot: (shotId: string) => void
  duplicateObject: (objectId: string) => string | null
  removeObject: (objectId: string) => void
  setActiveCamera: (cameraId: string, keepSelection?: boolean) => void
  selectRoutePoint: (pointId: string | null) => void
  selectCharacterPath: (characterId: string | null) => void
  setTimelineOpen: (open: boolean) => void
  setCameraPathPickerOpen: (open: boolean) => void
  selectCameraPath: (pathId: string | null, pointId?: string | null) => void
  selectCameraPathHandle: (pathId: string, handle: DirectorCameraPathHandle) => void
  selectTimelineClip: (clipId: string | null) => void
  beginCameraPathDrawing: (options?: DirectorCameraPathDrawingOptions) => void
  setCameraPathDrawHeight: (height: number) => void
  addCameraPathDraftPoint: (point: DirectorVector3) => boolean
  removeLastCameraPathDraftPoint: () => void
  finishCameraPathDrawing: () => string | null
  cancelCameraPathDrawing: () => void
  beginCharacterPathDrawing: (characterId: string) => void
  addCharacterPathDraftPoint: (point: DirectorVector3) => boolean
  removeLastCharacterPathDraftPoint: () => void
  finishCharacterPathDrawing: () => string | null
  cancelCharacterPathDrawing: () => void
  addCameraPath: (path: DirectorCameraPath) => string | null
  updateCameraPath: (pathId: string, patch: Partial<DirectorCameraPath>) => void
  updateCameraPathPoint: (
    pathId: string,
    pointId: string,
    patch: Partial<DirectorCameraPathPoint>,
  ) => void
  moveCameraPath: (pathId: string, center: DirectorVector3) => void
  removeCameraPath: (pathId: string) => void
  updateTimelineClip: (
    clipId: string,
    patch: Partial<{ start: number; duration: number; name: string }>,
  ) => void
  removeTimelineClip: (clipId: string) => void
  addCharacterRoutePoint: (characterId: string) => string | null
  insertCharacterRoutePointAfter: (characterId: string, pointId: string) => string | null
  updateCharacterMotionPath: (
    characterId: string,
    patch: Partial<DirectorCharacterMotionPath>,
  ) => void
  updateCharacterRoutePoint: (
    characterId: string,
    pointId: string,
    patch: Partial<DirectorCharacterRoutePoint>,
  ) => void
  moveCharacterPath: (characterId: string, center: DirectorVector3) => void
  removeCharacterRoutePoint: (characterId: string, pointId: string) => void
  removeCharacterMotionPath: (characterId: string) => void
  setMotionPlaying: (playing: boolean) => void
  setMotionProgress: (progress: number) => void
  setVideoExporting: (exporting: boolean) => void
  advanceMotion: (deltaSeconds: number) => void
  setTimelineFps: (fps: NonNullable<DirectorDeskProject['timelineFps']>) => void
  setTimelineDuration: (duration: number) => void
  markStaged: () => void
}

type DirectorHistory = {
  current: DirectorDeskProject | null
  past: DirectorDeskProject[]
  future: DirectorDeskProject[]
}

const emptyHistory: DirectorHistory = { current: null, past: [], future: [] }
const closedSession = {
  history: emptyHistory,
  activeNodeId: null,
  project: null,
  selectedObjectId: null,
  selectedCrowdId: null,
  selectedRoutePointId: null,
  selectedCharacterPathId: null,
  selectedCameraPathId: null,
  selectedCameraPathPointId: null,
  selectedCameraPathHandle: null,
  selectedTimelineClipId: null,
  characterInspectorTab: 'properties' as const,
  timelineOpen: false,
  cameraPathPickerOpen: false,
  cameraPathDraft: null,
  characterPathDraft: null,
  viewMode: 'director' as const,
  cameraViewDraft: null,
  transformMode: 'translate' as const,
  motionPlaying: false,
  motionProgress: 0,
  motionLoop: true,
  videoExporting: false,
  videoFrame: null,
  dirty: false,
  directorViewSnapshot: DEFAULT_DIRECTOR_VIEW_SNAPSHOT,
}

export const useDirectorDeskSessionStore = create<DirectorDeskSessionState>((rawSet, get) => {
  let gestureStart: DirectorDeskProject | null = null
  const set = (
    value:
      | Partial<DirectorDeskSessionState>
      | ((s: DirectorDeskSessionState) => Partial<DirectorDeskSessionState>),
  ) => {
    const current = get(),
      next = typeof value === 'function' ? value(current) : value
    if (current?.activeNodeId && next.project && (current.videoExporting || !current.editable))
      return
    if (current.project && next.project && next.project !== current.project) {
      const previous = current.history.current === current.project ? current.history : emptyHistory
      // A changed reference or archive belongs to the current canvas, outside scene undo.
      const externalChange =
        next.project.scene.panoramaAssetId !== current.project.scene.panoramaAssetId ||
        (next.project.cameraShots !== current.project.cameraShots &&
          (next.project.cameraShots?.length !== current.project.cameraShots?.length ||
            next.project.cameraShots?.some(
              (shot, index) => shot.id !== current.project?.cameraShots?.[index]?.id,
            )))
      const snapshot = gestureStart ?? current.project
      const past =
        previous.past.at(-1) === snapshot ? previous.past : [...previous.past.slice(-49), snapshot]
      rawSet({
        ...next,
        history: externalChange ? emptyHistory : { current: next.project, past, future: [] },
      })
      if (externalChange) gestureStart = null
      return
    }
    rawSet(next)
  }
  const restoreHistory = (direction: 'undo' | 'redo') => {
    const state = get()
    const history = state.history
    const stack = direction === 'undo' ? history.past : history.future
    const project = stack.at(-1)
    if (
      !project ||
      !state.project ||
      history.current !== state.project ||
      !state.editable ||
      state.videoExporting ||
      state.motionPlaying
    )
      return
    gestureStart = null
    rawSet({
      project,
      cameraViewDraft: null,
      history:
        direction === 'undo'
          ? {
              current: project,
              past: stack.slice(0, -1),
              future: [...history.future, state.project],
            }
          : {
              current: project,
              past: [...history.past, state.project],
              future: stack.slice(0, -1),
            },
      selectedObjectId: project.objects.some((object) => object.id === state.selectedObjectId)
        ? state.selectedObjectId
        : null,
      selectedCrowdId: null,
      selectedRoutePointId: null,
      selectedCharacterPathId: null,
      selectedCameraPathId: null,
      selectedCameraPathPointId: null,
      selectedCameraPathHandle: null,
      selectedTimelineClipId: null,
      cameraPathDraft: null,
      characterPathDraft: null,
      dirty: true,
    })
  }
  return {
    editable: true,
    ...closedSession,
    setHistoryGesture: (active) => {
      gestureStart = active ? get().project : null
    },
    undo: () => restoreHistory('undo'),
    redo: () => restoreHistory('redo'),
    open: (activeNodeId, project) => {
      gestureStart = null
      // Initialization is distinct from an edit. A queued runtime may already
      // reserve activeNodeId while the previous editor left editable=false.
      rawSet({
        ...closedSession,
        activeNodeId,
        project: cloneDirectorProject(project),
        selectedObjectId: null,
      })
    },
    close: () => set(closedSession),
    setSelectedObjectId: (selectedObjectId) =>
      set((state) => ({
        selectedObjectId,
        characterInspectorTab:
          selectedObjectId === state.selectedObjectId ? state.characterInspectorTab : 'properties',
        selectedCrowdId: null,
        selectedRoutePointId: null,
        selectedCharacterPathId: null,
        selectedCameraPathId: null,
        selectedCameraPathPointId: null,
        selectedCameraPathHandle: null,
        selectedTimelineClipId: null,
      })),
    setCharacterInspectorTab: (characterInspectorTab) =>
      set(
        characterInspectorTab === 'pose'
          ? {
              characterInspectorTab,
              motionPlaying: false,
              selectedCharacterPathId: null,
              selectedRoutePointId: null,
            }
          : {
              characterInspectorTab,
            },
      ),
    selectCharacterCrowd: (selectedCrowdId) =>
      set((state) => {
        const crowd = state.project?.objects.filter((object) => object.crowdId === selectedCrowdId)
        if (!crowd?.length) return state

        const selectedObjectId = crowd.some((object) => object.id === state.selectedObjectId)
          ? state.selectedObjectId
          : crowd[0].id
        return {
          selectedCrowdId,
          selectedObjectId,
          selectedRoutePointId: null,
          selectedCharacterPathId: null,
          selectedCameraPathId: null,
          selectedCameraPathPointId: null,
          selectedCameraPathHandle: null,
          transformMode: 'translate',
        }
      }),
    setViewMode: (viewMode) =>
      set((state) => (state.viewMode === viewMode ? state : { viewMode, cameraViewDraft: null })),
    previewCameraEdit: (id, patch) =>
      set((state) =>
        state.editable &&
        !state.videoExporting &&
        state.viewMode === 'camera' &&
        state.project?.activeCameraId === id
          ? { cameraViewDraft: { ...state.cameraViewDraft, ...patch } }
          : state,
      ),
    resetCameraView: () => set({ cameraViewDraft: null }),
    saveCameraView: () =>
      set((state) => {
        const { project, cameraViewDraft } = state
        if (!project || !cameraViewDraft) return state
        const time = propertyTime(
          state.motionProgress * getDirectorTimelineDuration(project),
          project.timelineFps ?? 30,
        )
        return {
          project: {
            ...project,
            objects: project.objects.map((object) =>
              object.id === project.activeCameraId
                ? editDirectorObject(object, cameraViewDraft, time)
                : object,
            ),
          },
          cameraViewDraft: null,
          dirty: true,
        }
      }),
    setTransformMode: (transformMode) => set({ transformMode }),
    setAspectRatio: (aspectRatio) =>
      set((state) =>
        state.project
          ? {
              project: { ...state.project, aspectRatio },
              dirty: true,
            }
          : state,
      ),
    updateScene: (patch) =>
      set((state) =>
        state.project
          ? {
              project: {
                ...state.project,
                scene: { ...state.project.scene, ...patch },
              },
              dirty: true,
            }
          : state,
      ),
    updateObject: (objectId, patch) =>
      set((state) => {
        const { project } = state
        if (!project) return state
        const time = propertyTime(
          state.motionProgress * getDirectorTimelineDuration(project),
          project.timelineFps ?? 30,
        )
        const objects = project.objects.map((object) =>
          object.id === objectId ? editDirectorObject(object, patch, time) : object,
        )
        return { project: { ...project, objects }, dirty: true }
      }),
    moveCharacterCrowd: (crowdId, pivot) =>
      set((state) =>
        state.project
          ? {
              project: {
                ...state.project,
                objects: moveDirectorCharacterCrowd(state.project.objects, crowdId, pivot),
              },
              dirty: true,
            }
          : state,
      ),
    addObject: (object) =>
      set((state) =>
        state.project
          ? {
              project: {
                ...state.project,
                objects: [...state.project.objects, object],
              },
              selectedObjectId: object.id,
              selectedCrowdId: null,
              dirty: true,
            }
          : state,
      ),
    addCharacter: (modelId = 'ue4-mannequin', bodyType = 'mannequin') => {
      let nextId: string | null = null
      set((state) => {
        if (!state.project) return state
        const characters = state.project.objects.filter((object) => object.kind === 'character')
        nextId = createId('character')
        const object: DirectorSceneObject = {
          id: nextId,
          kind: 'character',
          name: `角色${characters.length + 1}`,
          position: [
            ((characters.length + 1) % 4) * 1.5 - 2.25,
            0,
            Math.floor((characters.length + 1) / 4) * 1.5,
          ],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          color: getNextDirectorCharacterColor(state.project.objects),
          characterModelId: modelId,
          characterBodyType: bodyType,
          characterPoseId: 'standing',
          characterActionId: 'none',
        }
        return {
          project: {
            ...state.project,
            objects: [...state.project.objects, object],
          },
          selectedObjectId: object.id,
          selectedCrowdId: null,
          selectedRoutePointId: null,
          selectedCharacterPathId: null,
          dirty: true,
        }
      })
      return nextId
    },
    addCharacterCrowd: (input) => {
      const createdIds: string[] = []
      set((state) => {
        if (!state.project) return state
        const normalizedInput = normalizeDirectorCharacterCrowdInput(input)
        const positions = getDirectorCharacterCrowdPositions(normalizedInput)
        const offset = getDirectorCharacterCrowdOffset(
          state.project.objects,
          normalizedInput.spacing,
        )
        const crowdId = createId('crowd')
        const nextObjects = [...state.project.objects]
        let characterCount = nextObjects.filter((object) => object.kind === 'character').length

        positions.forEach((position) => {
          characterCount += 1
          const objectId = createId('character')
          const object: DirectorSceneObject = {
            id: objectId,
            kind: 'character',
            name: `角色${characterCount}`,
            crowdId,
            position: [
              Number((position[0] + offset[0]).toFixed(4)),
              Number((position[1] + offset[1]).toFixed(4)),
              Number((position[2] + offset[2]).toFixed(4)),
            ],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            color: getNextDirectorCharacterColor(nextObjects),
            characterModelId: 'ue4-mannequin',
            characterBodyType: normalizedInput.bodyType,
            characterPoseId: 'standing',
            characterActionId: 'none',
          }
          nextObjects.push(object)
          createdIds.push(objectId)
        })

        return {
          project: { ...state.project, objects: nextObjects },
          selectedObjectId:
            createdIds[
              Math.floor(normalizedInput.rows / 2) * normalizedInput.columns +
                Math.floor(normalizedInput.columns / 2)
            ] ?? null,
          selectedCrowdId: crowdId,
          selectedRoutePointId: null,
          transformMode: 'translate',
          dirty: true,
        }
      })
      return createdIds
    },
    addCamera: (presetId) => {
      let nextId: string | null = null
      set((state) => {
        if (!state.project) return state
        const cameras = state.project.objects.filter((object) => object.kind === 'camera')
        const focusObject =
          state.project.objects.find(
            (object) => object.id === state.selectedObjectId && object.kind === 'character',
          ) ?? state.project.objects.find((object) => object.kind === 'character')
        const focusPath =
          focusObject?.motionPath?.keyframes.length && presetId !== 'current-view'
            ? normalizeCharacterMotionPath(focusObject.motionPath, focusObject)
            : null
        const project = state.project
        const time = state.motionProgress * getDirectorTimelineDuration(project)
        const fallback = project.timelineDuration ?? 6
        const pose = focusPath
          ? sampleCharacterRoute(
              focusPath,
              getDirectorCharacterMotionProgress(focusPath, time, fallback),
              getDirectorCharacterMotionRange(focusPath, fallback).duration,
            )
          : null
        const preset = resolveDirectorCameraPreset(
          presetId,
          pose ?? focusObject,
          state.directorViewSnapshot,
        )
        nextId = createId('camera')
        const object: DirectorSceneObject = {
          id: nextId,
          kind: 'camera',
          name: `机位${cameras.length + 1} · ${preset.label}`,
          position: preset.position,
          rotation: preset.rotation,
          scale: [1, 1, 1],
          color: '#60a5fa',
          fov: preset.fov,
          lookAtPosition: getDirectorCameraForwardTarget(preset.position, preset.rotation),
        }
        return {
          project: {
            ...state.project,
            activeCameraId: object.id,
            objects: [...state.project.objects, object],
          },
          selectedObjectId: object.id,
          selectedCrowdId: null,
          selectedRoutePointId: null,
          dirty: true,
        }
      })
      return nextId
    },
    addProp: (modelId = 'cube') => {
      let nextId: string | null = null
      set((state) => {
        if (!state.project) return state
        const props = state.project.objects.filter((object) => object.kind === 'cube')
        const sameModelCount = props.filter(
          (object) => (object.propModelId ?? 'cube') === modelId,
        ).length
        const model = getDirectorPropModel(modelId)
        nextId = createId('prop')
        const object: DirectorSceneObject = {
          id: nextId,
          kind: 'cube',
          name: `${model.label}${sameModelCount + 1}`,
          position: [
            2.5 + (props.length % 3) * 3,
            model.spawnY,
            Math.floor(props.length / 3) * 2.5,
          ],
          rotation: [0, 0, 0],
          scale: [1, 1, 1],
          color: model.color,
          propModelId: model.id,
          ...(!model.glbUrl && { propModelVersion: 2 as const }),
        }
        return {
          project: {
            ...state.project,
            objects: [...state.project.objects, object],
          },
          selectedObjectId: object.id,
          selectedCrowdId: null,
          selectedRoutePointId: null,
          dirty: true,
        }
      })
      return nextId
    },
    setDirectorViewSnapshot: (directorViewSnapshot) => set({ directorViewSnapshot }),
    addCameraShot: (shot) =>
      set((state) =>
        state.project
          ? {
              project: {
                ...state.project,
                cameraShots: [...(state.project.cameraShots ?? []), shot],
              },
              dirty: true,
            }
          : state,
      ),
    removeCameraShot: (shotId) =>
      set((state) =>
        state.project
          ? {
              project: {
                ...state.project,
                cameraShots: (state.project.cameraShots ?? []).filter((shot) => shot.id !== shotId),
              },
              dirty: true,
            }
          : state,
      ),
    duplicateObject: (objectId) => {
      let nextId: string | null = null
      set((state) => {
        if (!state.project) return state
        const source = state.project.objects.find((object) => object.id === objectId)
        if (!source) return state
        nextId = createId(source.kind)
        const copy: DirectorSceneObject = {
          ...structuredClone(source),
          id: nextId,
          name: `${source.name} 副本`,
          crowdId: undefined,
          position: [source.position[0] + 1, source.position[1], source.position[2] + 1],
          motionPath: source.motionPath
            ? {
                ...structuredClone(source.motionPath),
                keyframes: source.motionPath.keyframes.map((point) => ({
                  ...structuredClone(point),
                  id: createId(`${nextId}-route`),
                  position: [point.position[0] + 1, point.position[1], point.position[2] + 1],
                })),
              }
            : undefined,
        }
        return {
          project: {
            ...state.project,
            activeCameraId: copy.kind === 'camera' ? copy.id : state.project.activeCameraId,
            objects: [...state.project.objects, copy],
          },
          selectedObjectId: copy.id,
          selectedCrowdId: null,
          selectedRoutePointId: null,
          dirty: true,
        }
      })
      return nextId
    },
    removeObject: (objectId) =>
      set((state) => {
        if (!state.project) return state
        const target = state.project.objects.find((object) => object.id === objectId)
        if (!target) return state
        const cameras = state.project.objects.filter((object) => object.kind === 'camera')
        if (target.kind === 'camera' && cameras.length <= 1) return state
        const removedTargetPosition = getDirectorObjectLookAtPosition(target)
        const originalObjects = state.project.objects
        const objects = originalObjects
          .filter((object) => object.id !== objectId)
          .map((object) =>
            object.kind === 'camera' && object.lookAtTargetId === objectId
              ? {
                  ...object,
                  lookAtTargetId: undefined,
                  lookAtPosition: removedTargetPosition,
                  rotation: getDirectorSceneCameraRotation(object, originalObjects),
                }
              : object,
          )
        const fallbackCamera = objects.find((object) => object.kind === 'camera')
        return {
          project: {
            ...state.project,
            activeCameraId:
              state.project.activeCameraId === objectId
                ? (fallbackCamera?.id ?? state.project.activeCameraId)
                : state.project.activeCameraId,
            objects,
            cameraShots: (state.project.cameraShots ?? []).filter(
              (shot) => shot.cameraId !== objectId,
            ),
            cameraPaths: (state.project.cameraPaths ?? []).map((path) =>
              path.lookAtTargetId === objectId ? { ...path, lookAtTargetId: undefined } : path,
            ),
          },
          selectedObjectId:
            state.selectedObjectId === objectId
              ? (fallbackCamera?.id ?? null)
              : state.selectedObjectId,
          selectedCrowdId:
            state.selectedCrowdId === target.crowdId &&
            !objects.some((object) => object.crowdId === target.crowdId)
              ? null
              : state.selectedCrowdId,
          selectedRoutePointId: null,
          selectedCharacterPathId:
            state.selectedCharacterPathId === objectId ? null : state.selectedCharacterPathId,
          dirty: true,
        }
      }),
    setActiveCamera: (cameraId, keepSelection = false) =>
      set((state) => {
        if (
          !state.project?.objects.some(
            (object) => object.id === cameraId && object.kind === 'camera',
          )
        ) {
          return state
        }
        const project = { ...state.project, activeCameraId: cameraId }
        if (keepSelection || state.viewMode === 'camera')
          return {
            project,
            dirty: true,
            cameraViewDraft:
              cameraId === state.project.activeCameraId ? state.cameraViewDraft : null,
          }
        return {
          project,
          selectedObjectId: cameraId,
          selectedCrowdId: null,
          selectedRoutePointId: null,
          selectedCharacterPathId: null,
          dirty: true,
        }
      }),
    selectRoutePoint: (selectedRoutePointId) =>
      set({
        selectedRoutePointId,
        motionPlaying: false,
      }),
    selectCharacterPath: (selectedCharacterPathId) =>
      set((state) => {
        const character = state.project?.objects.find(
          (object) =>
            object.id === selectedCharacterPathId &&
            object.kind === 'character' &&
            Boolean(object.motionPath?.keyframes.length),
        )
        if (selectedCharacterPathId && !character) return state
        return {
          selectedCharacterPathId,
          selectedObjectId: character?.id ?? state.selectedObjectId,
          characterInspectorTab: 'properties',
          selectedCrowdId: null,
          selectedRoutePointId: null,
          selectedCameraPathId: null,
          selectedCameraPathPointId: null,
          selectedCameraPathHandle: null,
          selectedTimelineClipId: null,
          motionPlaying: false,
        }
      }),
    setTimelineOpen: (timelineOpen) => set({ timelineOpen }),
    setCameraPathPickerOpen: (cameraPathPickerOpen) =>
      set(
        cameraPathPickerOpen
          ? {
              cameraPathPickerOpen,
              selectedCameraPathId: null,
              selectedCameraPathPointId: null,
              selectedCameraPathHandle: null,
              selectedTimelineClipId: null,
              selectedCharacterPathId: null,
              selectedRoutePointId: null,
            }
          : { cameraPathPickerOpen },
      ),
    selectCameraPath: (selectedCameraPathId, selectedCameraPathPointId = null) =>
      set((state) => ({
        selectedCameraPathId,
        selectedCameraPathPointId,
        selectedCameraPathHandle: selectedCameraPathId
          ? selectedCameraPathPointId
            ? null
            : 'pivot'
          : null,
        selectedObjectId: selectedCameraPathId ? null : state.selectedObjectId,
        selectedCrowdId: selectedCameraPathId ? null : state.selectedCrowdId,
        selectedRoutePointId: null,
        selectedCharacterPathId: null,
        motionPlaying: false,
      })),
    selectCameraPathHandle: (selectedCameraPathId, selectedCameraPathHandle) =>
      set({
        selectedCameraPathId,
        selectedCameraPathPointId: null,
        selectedCameraPathHandle,
        selectedObjectId: null,
        selectedCrowdId: null,
        selectedRoutePointId: null,
        selectedCharacterPathId: null,
        motionPlaying: false,
      }),
    selectTimelineClip: (selectedTimelineClipId) =>
      set((state) => {
        const clip = state.project?.cameraTimeline?.tracks
          .flatMap((track) => track.clips)
          .find((candidate) => candidate.id === selectedTimelineClipId)
        return {
          selectedTimelineClipId,
          selectedCameraPathId: clip?.pathId ?? state.selectedCameraPathId,
          selectedCameraPathPointId: null,
          selectedCameraPathHandle: clip ? 'pivot' : state.selectedCameraPathHandle,
          selectedObjectId: clip ? null : state.selectedObjectId,
          selectedCrowdId: clip ? null : state.selectedCrowdId,
          selectedCharacterPathId: null,
          motionPlaying: false,
        }
      }),
    beginCameraPathDrawing: (options) =>
      set({
        cameraPathDraft: {
          mode: options?.presetId ? 'preset' : 'manual',
          presetId: options?.presetId,
          focusObjectId: options?.focusObjectId,
          points: [],
          height: 1.5,
        },
        characterPathDraft: null,
        cameraPathPickerOpen: false,
        motionPlaying: false,
      }),
    setCameraPathDrawHeight: (height) =>
      set((state) => ({
        cameraPathDraft: state.cameraPathDraft
          ? {
              ...state.cameraPathDraft,
              height: Math.min(20, Math.max(0.1, height)),
            }
          : null,
      })),
    addCameraPathDraftPoint: (point) => {
      let added = false
      set((state) => {
        if (!state.cameraPathDraft) return state
        const previous = state.cameraPathDraft.points.at(-1)
        if (previous && Math.hypot(point[0] - previous[0], point[2] - previous[2]) < 0.08) {
          return state
        }
        added = true
        return {
          cameraPathDraft: {
            ...state.cameraPathDraft,
            points: [...state.cameraPathDraft.points, point],
          },
        }
      })
      return added
    },
    removeLastCameraPathDraftPoint: () =>
      set((state) => {
        const draft = state.cameraPathDraft
        if (!draft?.points.length) return state
        return {
          cameraPathDraft: {
            ...draft,
            points: draft.points.slice(0, -1),
          },
        }
      }),
    finishCameraPathDrawing: () => {
      let pathId: string | null = null
      set((state) => {
        const draft = state.cameraPathDraft
        if (
          !state.project ||
          !draft ||
          (draft.mode === 'manual' && draft.points.length < 2) ||
          (draft.mode === 'preset' && draft.points.length < 1)
        ) {
          return state
        }
        const focusObject = draft.focusObjectId
          ? state.project.objects.find(
              (object) =>
                object.id === draft.focusObjectId &&
                object.kind === 'character' &&
                object.visible !== false,
            )
          : undefined
        const camera = state.project.objects.find(
          (object) => object.id === state.project?.activeCameraId && object.kind === 'camera',
        )
        if (draft.mode === 'preset' && (!draft.presetId || !camera)) {
          return state
        }
        const id = createId()
        const path: DirectorCameraPath =
          draft.mode === 'preset' && draft.presetId && camera
            ? createDirectorCameraPresetPath({
                camera,
                center: draft.points[0]!,
                createdAt: new Date().toISOString(),
                createPointId: () => createId('camera-path-point'),
                focusObjectId: focusObject?.id,
                pathId: id,
                pathNumber: (state.project.cameraPaths?.length ?? 0) + 1,
                presetId: draft.presetId,
              })
            : {
                id,
                name: `手绘路径 ${(state.project.cameraPaths?.length ?? 0) + 1}`,
                points: createDirectorCameraPathPoints(draft.points, () =>
                  createId('camera-path-point'),
                ),
                closed: false,
                easing: 'ease-in-out',
                lookAtTargetId: focusObject?.id,
                lookAtPosition: [...DEFAULT_DIRECTOR_CAMERA_LOOK_AT_POSITION],
                createdAt: new Date().toISOString(),
              }
        const appended = appendDirectorCameraPath(state.project, path, () =>
          createId('camera-timeline'),
        )
        pathId = path.id
        return {
          project: appended.project,
          cameraPathDraft: null,
          selectedCameraPathId: path.id,
          selectedCameraPathPointId: null,
          selectedCameraPathHandle: 'pivot',
          selectedTimelineClipId: appended.clipId,
          timelineOpen: true,
          dirty: true,
        }
      })
      return pathId
    },
    cancelCameraPathDrawing: () => set({ cameraPathDraft: null }),
    beginCharacterPathDrawing: (characterId) =>
      set((state) => {
        const character = state.project?.objects.find(
          (object) =>
            object.id === characterId && object.kind === 'character' && object.visible !== false,
        )
        if (!character) return state
        return {
          characterPathDraft: {
            characterId,
            points: [[...character.position]],
            height: character.position[1],
          },
          cameraPathDraft: null,
          cameraPathPickerOpen: false,
          selectedObjectId: characterId,
          selectedCrowdId: null,
          selectedRoutePointId: null,
          selectedCameraPathId: null,
          selectedCameraPathPointId: null,
          selectedCameraPathHandle: null,
          selectedTimelineClipId: null,
          motionPlaying: false,
          viewMode: 'director',
        }
      }),
    addCharacterPathDraftPoint: (point) => {
      let added = false
      set((state) => {
        const draft = state.characterPathDraft
        if (!draft) return state
        const previous = draft.points.at(-1)
        if (previous && Math.hypot(point[0] - previous[0], point[2] - previous[2]) < 0.08) {
          return state
        }
        added = true
        return {
          characterPathDraft: {
            ...draft,
            points: [...draft.points, point],
          },
        }
      })
      return added
    },
    removeLastCharacterPathDraftPoint: () =>
      set((state) => {
        const draft = state.characterPathDraft
        if (!draft || draft.points.length <= 1) return state
        return {
          characterPathDraft: {
            ...draft,
            points: draft.points.slice(0, -1),
          },
        }
      }),
    finishCharacterPathDrawing: () => {
      let pointId: string | null = null
      set((state) => {
        const draft = state.characterPathDraft
        if (!state.project || !draft || draft.points.length < 2) return state
        const result = replaceCharacterRoutePointsMutation(
          state.project.objects,
          draft.characterId,
          draft.points,
          () => createId(`${draft.characterId}-route`),
        )
        if (!result) return state
        pointId = result.pointId
        const project = { ...state.project, objects: result.objects }
        const character = project.objects.find((object) => object.id === draft.characterId)
        const path = character?.motionPath
        const firstPointId = path?.keyframes[0]?.id ?? result.pointId
        return {
          project,
          characterPathDraft: null,
          selectedObjectId: draft.characterId,
          selectedCharacterPathId: draft.characterId,
          selectedRoutePointId: firstPointId,
          timelineOpen: true,
          motionPlaying: false,
          motionProgress: 0,
          dirty: true,
        }
      })
      return pointId
    },
    cancelCharacterPathDrawing: () => set({ characterPathDraft: null }),
    addCameraPath: (path) => {
      let clipId: string | null = null
      set((state) => {
        if (!state.project || path.points.length < 2) return state
        const appended = appendDirectorCameraPath(state.project, path, () =>
          createId('camera-timeline'),
        )
        clipId = appended.clipId
        return {
          project: appended.project,
          selectedCameraPathId: path.id,
          selectedCameraPathPointId: null,
          selectedCameraPathHandle: 'pivot',
          selectedTimelineClipId: appended.clipId,
          selectedObjectId: null,
          selectedCrowdId: null,
          cameraPathPickerOpen: false,
          timelineOpen: true,
          dirty: true,
        }
      })
      return clipId
    },
    updateCameraPath: (pathId, patch) =>
      set((state) =>
        state.project
          ? {
              project: updateDirectorCameraPathMutation(state.project, pathId, patch),
              dirty: true,
            }
          : state,
      ),
    updateCameraPathPoint: (pathId, pointId, patch) =>
      set((state) =>
        state.project
          ? {
              project: updateDirectorCameraPathPointMutation(state.project, pathId, pointId, patch),
              dirty: true,
            }
          : state,
      ),
    moveCameraPath: (pathId, center) =>
      set((state) =>
        state.project
          ? {
              project: moveDirectorCameraPathMutation(state.project, pathId, center),
              dirty: true,
            }
          : state,
      ),
    removeCameraPath: (pathId) =>
      set((state) =>
        state.project
          ? {
              project: removeDirectorCameraPathMutation(state.project, pathId),
              selectedCameraPathId:
                state.selectedCameraPathId === pathId ? null : state.selectedCameraPathId,
              selectedCameraPathPointId: null,
              selectedCameraPathHandle: null,
              selectedTimelineClipId: null,
              dirty: true,
            }
          : state,
      ),
    updateTimelineClip: (clipId, patch) =>
      set((state) =>
        state.project
          ? {
              project: updateDirectorCameraTimelineClipMutation(state.project, clipId, patch),
              dirty: true,
            }
          : state,
      ),
    removeTimelineClip: (clipId) =>
      set((state) => {
        if (!state.project) return state
        const project = removeDirectorCameraTimelineClipMutation(state.project, clipId)
        const selectedPathExists = project.cameraPaths?.some(
          (path) => path.id === state.selectedCameraPathId,
        )
        return {
          project,
          selectedTimelineClipId:
            state.selectedTimelineClipId === clipId ? null : state.selectedTimelineClipId,
          selectedCameraPathId: selectedPathExists ? state.selectedCameraPathId : null,
          selectedCameraPathPointId: selectedPathExists ? state.selectedCameraPathPointId : null,
          selectedCameraPathHandle: selectedPathExists ? state.selectedCameraPathHandle : null,
          dirty: true,
        }
      }),
    addCharacterRoutePoint: (characterId) => {
      let pointId: string | null = null
      set((state) => {
        if (!state.project) return state
        const result = addCharacterRoutePointMutation(state.project.objects, characterId, () =>
          createId(`${characterId}-route`),
        )
        if (!result) return state
        pointId = result.pointId
        const project = { ...state.project, objects: result.objects }
        const character = project.objects.find((object) => object.id === characterId)
        const path = character?.motionPath
        const fallbackDuration = project.timelineDuration ?? 6
        const timelineDuration = getDirectorTimelineDuration(project) || fallbackDuration
        const range = path
          ? getDirectorCharacterMotionRange(path, fallbackDuration)
          : { start: 0, duration: fallbackDuration }
        return {
          project,
          selectedObjectId: characterId,
          selectedCrowdId: null,
          selectedRoutePointId: result.pointId,
          timelineOpen: true,
          motionPlaying: false,
          motionProgress: (range.start + result.pointTime * range.duration) / timelineDuration,
          dirty: true,
        }
      })
      return pointId
    },
    insertCharacterRoutePointAfter: (characterId, selectedPointId) => {
      let pointId: string | null = null
      set((state) => {
        if (!state.project) return state
        const result = insertCharacterRoutePointMutation(
          state.project.objects,
          characterId,
          selectedPointId,
          () => createId(`${characterId}-route`),
        )
        if (!result) return state
        pointId = result.pointId
        return {
          project: { ...state.project, objects: result.objects },
          selectedRoutePointId: result.pointId,
          dirty: true,
        }
      })
      return pointId
    },
    updateCharacterMotionPath: (characterId, patch) =>
      set((state) =>
        state.project
          ? {
              project: {
                ...state.project,
                objects: updateCharacterMotionPathMutation(
                  state.project.objects,
                  characterId,
                  patch,
                ),
              },
              dirty: true,
            }
          : state,
      ),
    updateCharacterRoutePoint: (characterId, pointId, patch) =>
      set((state) =>
        state.project
          ? {
              project: {
                ...state.project,
                objects: updateCharacterRoutePointMutation(
                  state.project.objects,
                  characterId,
                  pointId,
                  patch,
                ),
              },
              dirty: true,
            }
          : state,
      ),
    moveCharacterPath: (characterId, center) =>
      set((state) =>
        state.project
          ? {
              project: {
                ...state.project,
                objects: moveCharacterRouteMutation(state.project.objects, characterId, center),
              },
              dirty: true,
            }
          : state,
      ),
    removeCharacterRoutePoint: (characterId, pointId) =>
      set((state) =>
        state.project
          ? {
              project: {
                ...state.project,
                objects: removeCharacterRoutePointMutation(
                  state.project.objects,
                  characterId,
                  pointId,
                ),
              },
              selectedRoutePointId:
                state.selectedRoutePointId === pointId ? null : state.selectedRoutePointId,
              motionPlaying: false,
              dirty: true,
            }
          : state,
      ),
    removeCharacterMotionPath: (characterId) =>
      set((state) => {
        if (
          !state.project?.objects.some(
            (object) =>
              object.id === characterId &&
              object.kind === 'character' &&
              Boolean(object.motionPath?.keyframes.length),
          )
        ) {
          return state
        }
        return {
          project: {
            ...state.project,
            objects: state.project.objects.map((object) =>
              object.id === characterId ? { ...object, motionPath: undefined } : object,
            ),
          },
          selectedCharacterPathId:
            state.selectedCharacterPathId === characterId ? null : state.selectedCharacterPathId,
          selectedRoutePointId: null,
          motionPlaying: false,
          dirty: true,
        }
      }),
    setMotionPlaying: (motionPlaying) => set({ motionPlaying }),
    setMotionProgress: (motionProgress) =>
      set({
        motionProgress: Math.min(1, Math.max(0, motionProgress)),
        motionPlaying: false,
      }),
    setVideoExporting: (videoExporting) => set({ videoExporting }),
    advanceMotion: (deltaSeconds) =>
      set((state) => {
        if (!state.motionPlaying || !state.project || state.videoFrame) return state
        const duration = Math.max(
          0.1,
          getDirectorTimelineDuration(state.project) || state.project.timelineDuration || 6,
        )
        const motionProgress = state.motionProgress + deltaSeconds / duration
        if (state.motionLoop && !state.videoExporting) return { motionProgress: motionProgress % 1 }
        return motionProgress >= 1
          ? { motionProgress: 1, motionPlaying: false }
          : { motionProgress }
      }),
    setTimelineFps: (timelineFps) =>
      set((state) =>
        state.project ? { project: { ...state.project, timelineFps }, dirty: true } : state,
      ),
    setTimelineDuration: (timelineDuration) =>
      set((state) =>
        state.project
          ? {
              project: {
                ...state.project,
                timelineDuration: Math.min(600, Math.max(1, timelineDuration)),
              },
              dirty: true,
            }
          : state,
      ),
    markStaged: () => set({ dirty: false }),
  }
})

export function getDirectorExportSampleTime() {
  const { videoFrame, motionProgress } = useDirectorDeskSessionStore.getState()
  return videoFrame ? videoFrame.timelineDuration * motionProgress : undefined
}
