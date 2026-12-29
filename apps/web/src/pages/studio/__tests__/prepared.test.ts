import { expect, it } from 'vitest'
import { studioPrepared, studioMissingBuild } from '@/pages/studio/scene/prepared'
import { applyStudioResult } from '@/pages/studio/scene/merge'
import { emptyStudioDocument, studioEntity } from '@/pages/studio/scene/document'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'
import type { StudioBuildResult } from '@/types/studio'

const build: StudioBuildResult = {
  asset: {
    id: 'glb',
    projectId: 'p',
    name: 'scene.glb',
    contentType: 'model/gltf-binary',
    byteSize: 172896,
    width: 0,
    height: 0,
    metadata: {},
    url: '',
    createdAt: '',
  },
  source: 'generated scene',
  duration: 12,
}
function fixture() {
  const base = emptyStudioDocument()
  const camera = studioEntity('camera')
  const plan = { ...base, entities: [camera], duration: 12 }
  const edit = { ...base, background: '#112233' }
  const turn = {
    run: { id: 'run', status: 'succeeded' },
    steps: [
      {
        id: 1,
        name: 'studio_read_scene',
        outcome: 'success',
        result: { details: { document: base } },
      },
      {
        id: 2,
        name: 'studio_build_scene',
        outcome: 'success',
        result: {
          details: { prepared: true, baseRevision: 0, readStepId: 1, build, document: plan },
        },
      },
      {
        id: 3,
        name: 'studio_edit_scene',
        outcome: 'success',
        result: { details: { prepared: true, baseRevision: 0, readStepId: 1, document: edit } },
      },
      { id: 4, name: 'studio_build_scene', outcome: 'error' },
      {
        id: 5,
        name: 'studio_read_scene',
        outcome: 'success',
        result: { details: { document: { ...base, background: '#eeeeee' } } },
      },
    ],
  } as unknown as AgentRunDetail
  return { base, camera, turn }
}
it('combines a build and subsequent edits without losing geometry or the build camera plan', () => {
  const { base, camera, turn } = fixture()
  const result = studioPrepared(turn)!
  expect(result.build?.asset.id).toBe('glb')
  expect(result.baseDocument).toEqual(base)
  expect(result.document?.entities).toEqual([camera])
  expect(result.document?.background).toBe('#112233')
  expect(result.document?.duration).toBe(12)
  const applied = applyStudioResult(base, result.baseDocument!, result, turn.run.id)
  expect(applied.baseAssetId).toBe('glb')
  expect(applied.entities).toEqual([camera])
  expect(applied.appliedRunIds).toEqual(['run'])
})
it('keeps earlier edit deltas while allowing later tools to change the same field', () => {
  const { base, turn } = fixture()
  turn.steps.push({
    ...turn.steps[2],
    id: 6,
    name: 'studio_edit_scene',
    outcome: 'success',
    result: {
      details: {
        prepared: true,
        baseRevision: 0,
        readStepId: 1,
        document: { ...base, background: '#334455' },
      },
    },
  })
  const result = studioPrepared(turn)!
  expect(result.document?.background).toBe('#334455')
  expect(result.document?.entities).toHaveLength(1)
  expect(result.build?.asset.id).toBe('glb')
})
it('detects a missing GLB behind an old marker without automatically replaying it', () => {
  const { base, turn } = fixture()
  const broken = { ...base, appliedRunIds: ['run'], background: '#778899' }
  const result = studioPrepared(turn)!
  expect(studioMissingBuild(broken, result, 'run')).toBe(true)
  expect(applyStudioResult(broken, base, result, 'run')).toBe(broken)
  const repaired = applyStudioResult({ ...broken, appliedRunIds: [] }, base, result, 'run')
  expect(repaired.baseAssetId).toBe('glb')
  expect(repaired.background).toBe('#778899')
  expect(repaired.entities).toHaveLength(1)
  expect(studioMissingBuild(repaired, result, 'run')).toBe(false)
  expect(studioMissingBuild({ ...broken, baseAssetId: 'different-model' }, result, 'run')).toBe(
    false,
  )
})
