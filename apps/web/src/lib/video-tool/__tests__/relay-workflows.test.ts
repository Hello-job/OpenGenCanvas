import { describe, expect, it } from 'vitest'
import type { ModelTemplate, GenerationSettings } from '@opengencanvas/client/lib/models/parameters'
import type { VideoAsset } from '@/types/video-tool'
import {
  sourceVideoIssue,
  supportsVideoWorkflow,
  videoTaskMode,
  videoTaskSettings,
  videoTaskFields,
} from '../workflows'

const model = {
  kind: 'video',
  canGenerate: true,
  maxVideos: 1,
  maxImages: 4,
  videoTaskModes: ['reference', 'edit', 'extend'],
  fields: ['ratio', 'duration', 'resolution', 'audio'].map((key) => ({ key })),
} as ModelTemplate
const edit = { ...model, videoTaskModes: undefined, supportsVideoRetake: true, minVideos: 1 }
const settings: GenerationSettings = {
  modelId: 'model',
  templateRevision: 'v1',
  drafts: {},
  parameters: { ratio: '16:9', duration: 8, resolution: '720p', audio: false },
}
const video = { durationMs: 4100 } as VideoAsset

describe('video tool relay', () => {
  it('reserves native continuation for models that support it', () => {
    for (const task of ['edit', 'remake', 'extend'] as const)
      expect(supportsVideoWorkflow(model, task)).toBe(true)
    expect(supportsVideoWorkflow(edit, 'edit')).toBe(true)
    expect(supportsVideoWorkflow(edit, 'extend')).toBe(false)
    expect(supportsVideoWorkflow(edit, 'remake')).toBe(false)
    expect(supportsVideoWorkflow({ ...model, canGenerate: false }, 'extend')).toBe(false)
    expect(supportsVideoWorkflow({ ...model, maxVideos: 0 }, 'edit')).toBe(false)
    expect(videoTaskMode(edit, 'edit')).toBeUndefined()
  })
  it('prices an edit using measured seconds and preserves the requested extension duration', () => {
    const mode = videoTaskMode(model, 'edit')
    expect(videoTaskMode(model, 'remake', 'subject')).toBe('edit')
    expect(videoTaskMode(model, 'remake', 'motion')).toBeUndefined()
    expect(videoTaskSettings(settings, mode, video.durationMs)?.parameters).toEqual({
      ...settings.parameters,
      ratio: 'adaptive',
      duration: 5,
    })
    expect(videoTaskFields(model, mode).map((f) => f.key)).toEqual(['resolution', 'audio'])
    expect(
      videoTaskSettings(settings, videoTaskMode(model, 'extend'), video.durationMs)?.parameters,
    ).toEqual({
      ...settings.parameters,
      ratio: 'adaptive',
      duration: 8,
    })
    expect(videoTaskFields(model, 'extend').map((f) => f.key)).toContain('duration')
    expect(videoTaskSettings(settings, undefined, video.durationMs)).toBe(settings)
    expect(settings.parameters.ratio).toBe('16:9')
  })
  it('rejects invalid source lengths before submission', () => {
    expect(sourceVideoIssue(edit, { ...video, durationMs: 10001 })).toContain('2–10')
    expect(sourceVideoIssue(model, { ...video, durationMs: 3999 }, 'edit')).toContain('4–30')
    expect(sourceVideoIssue(model, { ...video, durationMs: 30001 }, 'extend')).toContain('2–30')
    expect(sourceVideoIssue(model, { ...video, durationMs: 2000 }, 'extend')).toBe('')
  })
})
