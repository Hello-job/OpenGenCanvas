import { describe, expect, it } from 'vitest'
import {
  discoveredKind,
  manualDiscoveryKinds,
} from '@/pages/admin/model-management/utils/channel-discovery'

describe('渠道目录型号分类', () => {
  it('从 New API 同时声明的图片和通用 OpenAI 端点识别图片', () => {
    const model = {
      id: 'gateway-custom-model',
      modelType: 'text',
      supportedEndpointTypes: ['image-generation', 'openai'],
    }
    expect(discoveredKind(model, [])).toBe('image')
  })

  it('旧目录只提供 GPT Image 型号时仍提供图片配置', () => {
    for (const id of ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']) {
      const kind = discoveredKind({ id, supportedEndpointTypes: ['openai'] }, [])
      expect(kind).toBe('image')
      expect(manualDiscoveryKinds(kind, new Set(['chat']))).toEqual(['image'])
      expect(manualDiscoveryKinds(kind, new Set(['chat', 'image']))).toEqual([])
    }
  })

  it('分别识别已声明的推理、视频和音频类型', () => {
    expect(discoveredKind({ id: 'custom', modelType: 'text' }, [])).toBe('chat')
    for (const [endpoint, expected] of [
      ['video-generation', 'video'],
      ['audio-speech', 'audio'],
      ['embeddings', 'embedding'],
    ]) {
      expect(discoveredKind({ id: 'custom', supportedEndpointTypes: [endpoint] }, [])).toBe(
        expected,
      )
    }
    expect(manualDiscoveryKinds('embedding', new Set())).toEqual([])
  })

  it('只有通用协议或缺少类型信息时，保留所有可手动选择的类型', () => {
    for (const supportedEndpointTypes of [undefined, ['openai']]) {
      const kind = discoveredKind({ id: 'new-supplier-model', supportedEndpointTypes }, [])
      expect(kind).toBeUndefined()
      expect(manualDiscoveryKinds(kind, new Set())).toEqual(['chat', 'image', 'video', 'audio'])
    }
  })
})
