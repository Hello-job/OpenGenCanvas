import { describe, it, expect } from 'vitest'
import {
  buildCustomMedia,
  customMediaDraft,
} from '@/pages/admin/model-management/utils/custom-media'

describe('渠道媒体协议', () => {
  const common = {
    upstreamModel: 'image-v1',
    source: 'https://example.test/spec',
    promptLimit: 10000,
    reportsTokenUsage: false,
    parameters: [],
  }
  it('往返保存 Chat Completions 图片协议，忽略切换前的异步协议字段', () => {
    const config = { ...common, protocol: 'chat-image' as const }
    expect(
      buildCustomMedia({
        ...customMediaDraft(config),
        imageField: 'image_urls',
        rules: 'unused',
        reportsTokenUsage: true,
      }),
    ).toEqual(config)
  })
  it('旧版异步媒体配置保留参考图和参数规则', () => {
    const config = {
      ...common,
      imageField: 'image_urls' as const,
      minImages: 1,
      maxImages: 2,
      rules: [],
      parameters: [
        {
          key: 'resolution',
          label: '分辨率',
          target: 'resolution',
          values: ['1', '2'],
          default: '1',
        },
      ],
    }
    expect(buildCustomMedia(customMediaDraft(config))).toEqual(config)
  })
})
