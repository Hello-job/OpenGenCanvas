import { describe, expect, it } from 'vitest'
import { videoToolReuseSettings } from '@/lib/video-tool/generation'
import { imageToolReuse } from '@tests/fixtures/image-tool'
import type { VideoToolReuse } from '@/types/video-tool'

const input: VideoToolReuse = {
  task: {
    ...imageToolReuse.task,
    kind: 'video',
    source: 'video-generator',
    result: undefined,
    inputVideoAssetIds: ['00000000-0000-4000-8000-000000000004'],
  },
  references: imageToolReuse.references,
  videoReferences: [
    {
      ...imageToolReuse.references[0],
      id: '00000000-0000-4000-8000-000000000004',
      contentType: 'video/mp4',
      url: '/api/v1/video-assets/reference',
    },
  ],
}

describe('video input restoration', () => {
  it('preserves the frozen revision and parameters instead of adopting current defaults', () => {
    expect(videoToolReuseSettings(input)).toEqual({
      modelId: input.task.modelId,
      templateRevision: 'historical-revision',
      parameters: input.task.parameters,
      drafts: {},
    })
  })
  it('rejects a missing or reordered reference before changing any draft', () => {
    expect(() => videoToolReuseSettings({ ...input, videoReferences: [] })).toThrow(
      '历史输入不完整',
    )
    expect(() => videoToolReuseSettings({ ...input, references: [] })).toThrow('历史输入不完整')
  })
  it('rejects object parameters that the public controls cannot faithfully restore', () => {
    expect(() =>
      videoToolReuseSettings({
        ...input,
        task: {
          ...input.task,
          parameters: { unsupported: {} } as unknown as VideoToolReuse['task']['parameters'],
        },
      }),
    ).toThrow('历史参数格式无效')
  })
})
