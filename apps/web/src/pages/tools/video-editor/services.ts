import { videoEditorMessages } from '@/i18n/messages/video-editor'
import { defaultTranslate } from '@/components/video-editor/video-editor-context'
import type { VideoEditorServices, VideoEditorTranslate } from '@/components/video-editor/types'
import { loadAudioWaveformPeaks } from './runtime/audio-waveform.service'
import { createThumbnailStrip } from './runtime/thumbnail-strip'

export const translate: VideoEditorTranslate = (key, values) => {
  const message = videoEditorMessages[key.replace(/^videoEditor\./, '')]
  return (
    message?.replace(/\{(\w+)\}/g, (token, name: string) => String(values?.[name] ?? token)) ??
    defaultTranslate(key, values)
  )
}

export const editorContext = {
  t: translate,
  services: {
    loadThumbnails: createThumbnailStrip,
    loadWaveform: (url) => loadAudioWaveformPeaks(url, 'timeline'),
    probeAudio: async (url, signal) => {
      const { withVideoEngine, probeVideoAudioStream } = await import('@/lib/media/video/engine')
      return withVideoEngine(url, signal, probeVideoAudioStream)
    },
  } satisfies VideoEditorServices,
}
