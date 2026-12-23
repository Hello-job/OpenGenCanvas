import { useQuery } from '@tanstack/react-query'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import { listAudioVoices } from '@/services/api/audio-voices'
export function useAudioVoices(
  editor: CanvasEditor,
  modelId: string | undefined,
  enabled: boolean,
) {
  return useQuery(
    {
      queryKey: ['audio-voices', ...editor.modelsKey, modelId],
      queryFn: ({ signal }) => listAudioVoices(modelId!, signal),
      enabled: enabled && !!modelId,
      retry: false,
      staleTime: 0,
      gcTime: 0,
      refetchInterval: (query) =>
        query.state.data?.voices.some(
          (v) =>
            ['queued', 'uploading', 'cloning'].includes(v.status) ||
            (v.preview &&
              ['queued', 'submitting', 'processing', 'saving'].includes(v.preview.status)),
        )
          ? 2000
          : false,
    },
    editor.queryClient,
  )
}
