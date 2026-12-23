// View contract consumed by the copied open-ai-canvas renderer.
// References are resolved from OpenGenCanvas's authorized canvas, never model-provided URLs.
export type CanvasResourceReference = {
  id: string
  nodeId: string
  kind: 'image' | 'video' | 'audio' | 'text' | 'skill' | 'character' | 'tool'
  label: string
  title: string
  previewUrl?: string
  sourceType?: string
  active: boolean
  assetId?: string
  mentionToken?: string
  skill?: { skillId: string; skillName: string }
}
