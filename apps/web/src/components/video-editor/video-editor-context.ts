import type { useVideoEditor } from './hooks/use-video-editor'
import { createContext, useContext } from 'react'
import { videoEditorFallbackMessages } from '@/i18n/messages/video-editor-fallback'
import type { TextClip, VideoEditorServices, VideoEditorTranslate } from './types'

export const defaultTranslate: VideoEditorTranslate = (key, values) => {
  const message =
    videoEditorFallbackMessages[
      key.replace(/^videoEditor\./, '') as keyof typeof videoEditorFallbackMessages
    ] ?? key
  return message.replace(/\{(\w+)\}/g, (token, name: string) => String(values?.[name] ?? token))
}
export const VideoEditorContext = createContext<{
  t: VideoEditorTranslate
  services: VideoEditorServices
}>({ t: defaultTranslate, services: {} })
export function useI18n() {
  return useContext(VideoEditorContext)
}
export function useVideoEditorServices() {
  return useContext(VideoEditorContext).services
}

export const ClipActionsContext = createContext<Pick<
  ReturnType<typeof useVideoEditor>,
  | 'doc'
  | 'commit'
  | 'copyClip'
  | 'pasteClip'
  | 'canPaste'
  | 'linking'
  | 'linked'
  | 'selectedIds'
  | 'setSelection'
  | 'removeClips'
  | 'canSeparateAudio'
  | 'canRestoreAudio'
  | 'toggleAudioSeparation'
  | 'supportsAudioSeparation'
> | null>(null)

export const TextPreviewContext = createContext<(clip?: TextClip, field?: string) => void>(() => {})

export const MixedTextContext = createContext<{
  fields: Set<string>
  change: (clip: TextClip, field: string) => void
} | null>(null)
export function useTextChanges(onChange: (clip: TextClip) => void) {
  const batch = useContext(MixedTextContext)
  const { t } = useI18n()
  return {
    mixed: (field: string) => batch?.fields.has(field) ?? false,
    placeholder: t('videoEditor.multipleTextValues'),
    change: (clip: TextClip, field: string) => {
      if (batch) batch.change(clip, field)
      else onChange(clip)
    },
  }
}
