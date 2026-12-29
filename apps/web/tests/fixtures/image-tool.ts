import type { ImageToolReuse } from '@opengencanvas/client/types/image-tool'

export const imageToolReuse: ImageToolReuse = {
  task: {
    source: 'image-generator',
    scopeId: 'personal:tool-user',
    kind: 'image',
    id: '00000000-0000-4000-8000-000000000001',
    requestId: '00000000-0000-4000-8000-000000000002',
    modelId: 'seedream-4.5',
    modelName: 'Seedream 4.5',
    templateRevision: 'historical-revision',
    prompt: 'original prompt',
    parameters: { ratio: '16:9', resolution: '4K' },
    inputAssetIds: ['00000000-0000-4000-8000-000000000003'],
    status: 'uncertain',
    progress: 5,
    errorCode: 'generation_timeout',
    canReconcile: true,
    createdAt: '2026-11-06T04:00:00Z',
    updatedAt: '2026-11-06T04:01:00Z',
  },
  count: 2,
  references: [
    {
      id: '00000000-0000-4000-8000-000000000003',
      contentType: 'image/png',
      byteSize: 1024,
      width: 640,
      height: 360,
      createdAt: '2026-11-06T03:00:00Z',
      url: '/api/v1/image-assets/reference',
    },
  ],
}
