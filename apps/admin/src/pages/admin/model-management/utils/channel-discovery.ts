import type { components } from '@opengencanvas/contracts'
import type { Template } from '../types'

export type DiscoveryModel = components['schemas']['ChannelDiscoveryItem']
export type DiscoveryKind = 'chat' | 'image' | 'video' | 'audio'

export const discoveryKindLabels: Record<DiscoveryKind, string> = {
  chat: '推理',
  image: '图片',
  video: '视频',
  audio: '音频',
}

const mediaEndpoints: ReadonlyMap<string, DiscoveryKind> = new Map([
  ['image', 'image'],
  ['image-generation', 'image'],
  ['video', 'video'],
  ['video-generation', 'video'],
  ['audio', 'audio'],
  ['audio-speech', 'audio'],
] as const)

export function discoveredKind(
  model: DiscoveryModel,
  matchingTemplates: Template[],
): DiscoveryKind | 'embedding' | undefined {
  const type = model.modelType
  if (type === 'image' || type === 'video' || type === 'audio' || type === 'embedding') return type

  const endpoints = model.supportedEndpointTypes?.map((endpoint) => endpoint.toLowerCase()) ?? []
  const mediaKinds = new Set(
    endpoints.flatMap((endpoint) => {
      const kind = mediaEndpoints.get(endpoint)
      return kind ? [kind] : []
    }),
  )
  if (mediaKinds.size > 1) return undefined
  const [mediaKind] = mediaKinds
  if (mediaKind) return mediaKind
  if (endpoints.includes('embeddings')) return 'embedding'

  const [template] = matchingTemplates
  if (
    template &&
    (template.kind === 'image' || template.kind === 'video' || template.kind === 'audio') &&
    matchingTemplates.every((item) => item.kind === template.kind)
  )
    return template.kind

  // Older directories can return IDs alone. Family names suggest a modality, never an adapter.
  if (/^(?:gpt-image|dall-e)(?:-|$)/i.test(model.id)) return 'image'
  if (type === 'text') return 'chat'
}

export function manualDiscoveryKinds(
  kind: ReturnType<typeof discoveredKind>,
  savedKinds: ReadonlySet<string>,
): DiscoveryKind[] {
  if (kind === 'embedding') return []
  const kinds = kind ? [kind] : (Object.keys(discoveryKindLabels) as DiscoveryKind[])
  return kinds.filter((value) => !savedKinds.has(value))
}
