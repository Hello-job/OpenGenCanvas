import type { MediaAsset } from '@/types/media'
import type { VideoEditorSource } from '@/components/video-editor/types'
export const VIDEO_EDITOR_MEDIA_DRAG_TYPE = 'application/x-opengencanvas-video-editor-media'
export type CanvasMediaItem = VideoEditorSource & {
  identity: string
  thumbUrl?: string
  asset?: MediaAsset
}
