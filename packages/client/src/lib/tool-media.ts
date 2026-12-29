import { accountRequest } from '@opengencanvas/client/services/api/auth'

export type ToolMediaCatalog = {
  version: number
  files: Record<string, { id: string; contentType: string; byteSize: number }>
}

export const toolMediaQueryKey = ['tool-media'] as const

export function getToolMedia(signal?: AbortSignal) {
  return accountRequest<ToolMediaCatalog>('tool-media', undefined, 'GET', { signal })
}

export function toolMediaSource(
  catalog: ToolMediaCatalog | undefined,
  slot: string,
  fallback: string,
) {
  const file = catalog?.files[slot]
  return file ? `/api/v1/tool-media/${slot}/${file.id}` : fallback
}

export function coverSlot(src: string) {
  return `cover.${src.slice('/tool-covers/'.length, -'.webp'.length)}`
}

export const shortcutComparisons: Partial<Record<string, string>> = {
  cutout: '/tool-examples/camera-transparent.webp',
  enhance: '/skill-covers/mm-cinematic-environment-design.webp',
}

export const imageGenerationExamples = [
  {
    id: 'portrait',
    name: '质感人像摄影',
    cover: '/skill-covers/mm-micro-expression-video-generator.webp',
  },
  {
    id: 'poster',
    name: '设计感产品海报',
    cover: '/skill-covers/mm-product-dynamic-poster-video.webp',
  },
  {
    id: 'landscape',
    name: '自然风光排版',
    cover: '/skill-covers/mm-cinematic-environment-design.webp',
  },
] as const

export const smartEditExamples = [
  { id: 'product', name: '商品特写', url: '/tool-examples/camera-original.webp', kind: 'image' },
  {
    id: 'portrait',
    name: '人像摄影',
    url: '/skill-covers/mm-micro-expression-video-generator.webp',
    kind: 'image',
  },
  { id: 'close-up', name: '人物近景', url: '/tool-examples/video/fashion.mp4', kind: 'video' },
] as const

export const avatarPortraits = [
  { name: '生活分享', cover: 'lifestyle' },
  { name: '访谈嘉宾', cover: 'guest' },
  { name: '街头主持', cover: 'host' },
  { name: '故事讲述者', cover: 'storyteller' },
] as const

export const avatarImage = (cover: string) => `/tool-examples/digital-human/${cover}.webp`
