export { VideoEditor } from './video-editor'
export { useVideoEditor } from './hooks/use-video-editor'
export { audioEnvelope } from './utils/audio-envelope'
export {
  EMPTY_EDIT,
  editDuration,
  previewDuration,
  normalizeEdit,
  splitClip,
  duplicateClip,
  trimClip,
  moveVideo,
} from './utils/timeline'
export type {
  VideoEditorProps,
  VideoEditorOptions,
  VideoEditorSource,
  VideoEditorServices,
  VideoEditorExportRequest,
  VideoEditorExportSettings,
  VideoEditorTranslate,
  VideoEditDocument,
  EditSource,
  EditClip,
  MediaClip,
  TextClip,
  SubtitleClip,
} from './types'
