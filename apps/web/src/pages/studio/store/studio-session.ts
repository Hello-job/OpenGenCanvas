import { createStore } from 'zustand/vanilla'
import type {
  StudioAsset,
  StudioDocument,
  StudioEntity,
  StudioProject,
  StudioTreeItem,
} from '@/types/studio'
import { sampleActorTrack } from '@/pages/studio/scene/choreography'
import { emptyStudioDocument, studioEntity } from '@/pages/studio/scene/document'

export type StudioSaveMode = 'loading' | 'saved' | 'dirty' | 'saving' | 'error' | 'conflict'
export type StudioState = {
  projectId: string
  name: string
  document: StudioDocument
  assets: StudioAsset[]
  revision: number
  sequence: number
  acknowledged: number
  mode: StudioSaveMode
  error: string
  hydrated: boolean
  selectedId: string | null
  tree: StudioTreeItem[]
  gridVisible: boolean | null
  cameraId: string | null
  transformMode: 'translate' | 'rotate' | 'scale'
  playing: boolean
  playbackRate: number
  editing: boolean
  time: number
  exporting: boolean
  undo: StudioDocument[]
  redo: StudioDocument[]
}

export function createStudioSession(projectId: string) {
  const store = createStore<StudioState>(() => ({
    projectId,
    name: '',
    document: emptyStudioDocument(),
    assets: [],
    revision: 0,
    sequence: 0,
    acknowledged: 0,
    mode: 'loading',
    error: '',
    hydrated: false,
    selectedId: null,
    tree: [],
    gridVisible: null,
    cameraId: null,
    transformMode: 'translate',
    playing: false,
    playbackRate: 1,
    editing: false,
    time: 0,
    exporting: false,
    undo: [],
    redo: [],
  }))
  const edit = (change: (document: StudioDocument) => StudioDocument) => {
    const state = store.getState()
    if (!state.hydrated || state.exporting || state.mode === 'conflict') return
    const document = change(structuredClone(state.document))
    store.setState({
      document,
      sequence: state.sequence + 1,
      mode: state.mode === 'error' ? 'error' : 'dirty',
      undo: [...state.undo.slice(-49), state.document],
      redo: [],
    })
  }
  const update = (item: StudioTreeItem, patch: Partial<StudioTreeItem>) =>
    edit((doc) => {
      const track = doc.actorTracks?.find((entry) => entry.actorId === item.id)
      if (track && (patch.position || patch.rotation)) {
        const time = Math.round(store.getState().time * 100) / 100
        const pose = sampleActorTrack(track, time)
        const key = {
          time,
          position: patch.position ?? pose.position,
          yaw: patch.rotation?.[1] ?? pose.yaw,
        }
        const existing = track.keys.findIndex((entry) => Math.abs(entry.time - time) < 0.01)
        if (existing >= 0) track.keys[existing] = { ...key, time: track.keys[existing].time }
        else if (track.keys.length < 128)
          track.keys = [...track.keys, key].sort((a, b) => a.time - b.time)
        if (patch.rotation) track.faceMovement = false
      }
      const entity = doc.entities.find((entry) => entry.id === item.id)
      const { depth: _depth, kind: _kind, parentId: _parent, ...override } = { ...item, ...patch }
      if (entity) Object.assign(entity, patch)
      else {
        doc.overrides = [...doc.overrides.filter((entry) => entry.id !== item.id), override]
      }
      return doc
    })
  return {
    store,
    edit,
    update,
    hydrate: (project: StudioProject, assets: StudioAsset[]) =>
      store.setState({
        name: project.name,
        document: project.document,
        revision: project.revision,
        assets,
        hydrated: true,
        mode: 'saved',
        error: '',
        sequence: 0,
        acknowledged: 0,
        undo: [],
        redo: [],
      }),
    rename: (name: string) => {
      const state = store.getState()
      if (!name.trim() || name.length > 128 || state.mode === 'conflict') return
      store.setState({ name, sequence: state.sequence + 1, mode: 'dirty' })
    },
    addAsset: (asset: StudioAsset) =>
      store.setState((state) => ({
        assets: [...state.assets.filter((a) => a.id !== asset.id), asset],
      })),
    add: (kind: StudioEntity['kind'], assetId?: string, duration?: number) => {
      const entity = { ...studioEntity(kind), ...(assetId ? { assetId } : {}) }
      edit((doc) => ({
        ...doc,
        duration: Math.max(doc.duration, duration ?? doc.duration),
        entities: [...doc.entities, entity],
      }))
      store.setState({ selectedId: entity.id })
      return entity.id
    },
    remove: (id: string) =>
      edit((doc) => {
        const removed = new Set([id])
        let changed = true
        while (changed) {
          changed = false
          for (const e of doc.entities)
            if (e.parentId && removed.has(e.parentId) && !removed.has(e.id)) {
              removed.add(e.id)
              changed = true
            }
        }
        if (doc.entities.some((e) => removed.has(e.id)))
          doc.entities = doc.entities.filter((e) => !removed.has(e.id))
        else {
          const item = store.getState().tree.find((i) => i.id === id)
          if (item) {
            const { depth: _depth, kind: _kind, parentId: _parent, ...override } = item
            doc.overrides = [
              ...doc.overrides.filter((e) => e.id !== id),
              { ...override, visible: false },
            ]
          }
        }
        doc.actorTracks = doc.actorTracks?.filter((track) => !removed.has(track.actorId))
        doc.paths = doc.paths.filter(
          (p) => !removed.has(p.cameraId) && !removed.has(p.targetId ?? ''),
        )
        doc.shots = doc.shots.filter((s) => !removed.has(s.cameraId))
        return doc
      }),
    history: (direction: 'undo' | 'redo') => {
      const state = store.getState(),
        from = state[direction],
        document = from.at(-1)
      if (!document || state.exporting || state.mode === 'conflict') return
      store.setState({
        document: { ...document, appliedRunIds: state.document.appliedRunIds },
        [direction]: from.slice(0, -1),
        [direction === 'undo' ? 'redo' : 'undo']: [
          ...state[direction === 'undo' ? 'redo' : 'undo'],
          state.document,
        ],
        sequence: state.sequence + 1,
        mode: 'dirty',
      })
    },
  }
}
export type StudioSession = ReturnType<typeof createStudioSession>
