import { describe, expect, it } from 'vitest'
import { emptyStudioDocument, studioEntity } from '@/pages/studio/scene/document'
import { applyStudioResult, mergeStudioResult } from '@/pages/studio/scene/merge'
import { createStudioSession } from '@/pages/studio/store/studio-session'
import { StudioPersistence } from '@/pages/studio/services/persistence'
import type {
  StudioBuildResult,
  StudioProject,
  StudioSaveInput,
  StudioOverride,
  StudioDocument,
} from '@/types/studio'

const build: StudioBuildResult = {
  asset: {
    id: 'new-model',
    projectId: 'project',
    name: 'scene.glb',
    contentType: 'model/gltf-binary',
    byteSize: 1,
    width: 0,
    height: 0,
    metadata: {},
    createdAt: '',
    url: '',
  },
  source: 'new source',
  duration: 24,
}

describe('studio result merge', () => {
  it('applies a whitebox build and camera plan together while preserving newer camera edits', () => {
    const base = emptyStudioDocument()
    const camera = studioEntity('camera')
    base.entities = [camera]
    const current = structuredClone(base)
    current.entities[0].position = [9, 3, 6]
    current.entities[0].fov = 60
    const proposal = structuredClone(base)
    proposal.entities[0].fov = 45
    proposal.paths = [
      {
        id: 'previs-path/opening',
        name: 'Opening',
        cameraId: camera.id,
        points: [
          [0, 2, 10],
          [0, 2, 7],
        ],
        lookAt: [0, 2, 0],
        start: 0,
        duration: 8,
        easing: 'ease-in-out',
        closed: false,
        roll: 0,
      },
    ]
    proposal.shots = [{ id: 'previs-shot/opening', cameraId: camera.id, start: 0, end: 8 }]
    const merged = mergeStudioResult(current, base, { build, document: proposal })
    expect(merged.baseAssetId).toBe(build.asset.id)
    expect(merged.paths).toEqual(proposal.paths)
    expect(merged.shots).toEqual(proposal.shots)
    expect(merged.entities[0].position).toEqual([9, 3, 6])
    expect(merged.entities[0].fov).toBe(60)
    expect(base.paths).toEqual([])
  })

  it('preserves camera moves while an earlier save is in flight and results arrive', async () => {
    const base = emptyStudioDocument(),
      camera = studioEntity('camera')
    base.entities = [camera]
    const session = createStudioSession('project')
    const project: StudioProject = {
      id: 'project',
      name: 'Scene',
      revision: 0,
      document: base,
      createdAt: '',
      updatedAt: '',
    }
    session.hydrate(project, [])
    let resolveFirst!: (value: StudioProject) => void
    let started!: () => void
    const firstStarted = new Promise<void>((resolve) => {
      started = resolve
    })
    const requests: StudioSaveInput[] = []
    const persistence = new StudioPersistence(session, 'owner', {
      save: async (_id, input) => {
        requests.push(input)
        if (requests.length === 1)
          return new Promise<StudioProject>((resolve) => {
            resolveFirst = resolve
            started()
          })
        return { ...project, revision: input.baseRevision + 1, document: input.document }
      },
      receipt: async () => project,
      writeDraft: async () => {},
      removeDraft: async () => {},
    })
    session.edit((doc) => {
      doc.entities[0].position = [9, 3, 6]
      return doc
    })
    const saving = persistence.flush()
    // Wait only for the deliberately held transport, not a polling timer.
    await firstStarted
    session.edit((doc) => {
      doc.entities[0].rotation = [0, 0.4, 0]
      doc.entities[0].fov = 55
      return doc
    })
    session.edit((doc) => mergeStudioResult(doc, base, { build }))
    resolveFirst({ ...project, revision: 1, document: requests[0].document })
    await saving
    await persistence.flush()
    expect(requests).toHaveLength(2)
    expect(requests[1].baseRevision).toBe(1)
    expect(requests[1].document.baseAssetId).toBe('new-model')
    expect(requests[1].document.entities[0]).toMatchObject({
      position: [9, 3, 6],
      rotation: [0, 0.4, 0],
      fov: 55,
    })
    expect(session.store.getState().mode).toBe('saved')
    persistence.dispose()
  })

  it('keeps user camera fields and deletions while merging independent agent edits', () => {
    const base = emptyStudioDocument(),
      camera = studioEntity('camera'),
      removed = studioEntity('camera')
    base.entities = [camera, removed]
    const current = structuredClone(base),
      proposed = structuredClone(base)
    current.entities = [{ ...camera, position: [12, 3, 6], rotation: [0, 0.5, 0] }]
    proposed.entities[0].position = [99, 99, 99]
    proposed.entities[0].fov = 70
    const merged = mergeStudioResult(current, base, { document: proposed })
    expect(merged.entities).toHaveLength(1)
    expect(merged.entities[0]).toMatchObject({
      position: [12, 3, 6],
      rotation: [0, 0.5, 0],
      fov: 70,
    })
  })

  it('preserves imported camera overrides and paths but rejects a replaced base', () => {
    const base = emptyStudioDocument(),
      current = structuredClone(base)
    current.overrides = [
      {
        id: 'base/mainCamera',
        name: 'Camera',
        position: [8, 4, 6],
        rotation: [0, 0.6, 0],
        scale: [1, 1, 1],
        visible: true,
        fov: 60,
      },
    ]
    const merged = mergeStudioResult(current, base, { build })
    expect(merged.overrides).toEqual(current.overrides)
    expect(merged.paths).toEqual(current.paths)
    current.source = 'another generated scene'
    expect(() => mergeStudioResult(current, base, { build })).toThrow('底层场景已被替换')
  })
})

it('persists application identity and does not replay an edit after reload or undo', () => {
  const base = emptyStudioDocument(),
    camera = studioEntity('camera')
  base.entities = [camera]
  const incoming = structuredClone(base)
  incoming.entities[0].fov = 70
  const current = structuredClone(base)
  current.entities[0].rotation = [0, 0.8, 0]
  const run = crypto.randomUUID()
  const applied = applyStudioResult(current, base, { document: incoming }, run)
  expect(applied.entities[0]).toMatchObject({ fov: 70, rotation: [0, 0.8, 0] })
  const reloaded = JSON.parse(JSON.stringify(applied)) as typeof applied
  reloaded.entities[0].fov = 40
  expect(applyStudioResult(reloaded, base, { document: incoming }, run)).toBe(reloaded)
  const session = createStudioSession('project')
  session.hydrate(
    { id: 'project', name: 'Scene', revision: 1, createdAt: '', updatedAt: '', document: current },
    [],
  )
  session.edit(() => applied)
  session.history('undo')
  expect(session.store.getState().document.entities[0].fov).toBe(camera.fov)
  expect(session.store.getState().document.appliedRunIds).toEqual([run])
})

it('merges independent first overrides using the observed imported-camera pose', () => {
  const base = emptyStudioDocument()
  const camera: StudioOverride = {
    id: 'base/camera',
    name: 'Camera',
    position: [4, 3, 6],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    fov: 45,
  }
  const current: StudioDocument = { ...base, overrides: [{ ...camera, position: [9, 3, 6] }] }
  const incoming: StudioDocument = { ...base, overrides: [{ ...camera, fov: 70 }] }
  const merged = mergeStudioResult(current, base, { document: incoming, baseObjects: [camera] })
  expect(merged.overrides[0]).toMatchObject({ position: [9, 3, 6], fov: 70 })
  expect(
    mergeStudioResult(base, base, { document: incoming, baseObjects: [camera] }).overrides,
  ).toEqual(incoming.overrides)
})
