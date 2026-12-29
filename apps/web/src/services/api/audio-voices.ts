import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import { accountRequest, APIError } from '@opengencanvas/client/services/api/auth'
import type {
  AudioVoice,
  VoiceCloneInput,
  VoicePreviewInput,
  VoiceSampleInput,
  VoiceSample,
} from '@/types/audio-voices'
import type { components } from '@opengencanvas/contracts'
export const listAudioVoices = (modelId: string, signal?: AbortSignal) =>
  accountRequest<{ voices: AudioVoice[] }>(
    `audio-voices?modelId=${encodeURIComponent(modelId)}`,
    undefined,
    'GET',
    { signal },
  )
export const favoriteAudioVoice = (id: string, favorite: boolean) =>
  accountRequest(`audio-voices/${id}/favorite`, { favorite }, 'PUT')
export const renameAudioVoice = (voice: AudioVoice, name: string) =>
  accountRequest(`audio-voices/${voice.id}`, { name, version: voice.version }, 'PATCH')
export const removeAudioVoice = (voice: AudioVoice) =>
  accountRequest(`audio-voices/${voice.id}`, { version: voice.version }, 'DELETE')
export const cloneAudioVoice = (input: VoiceCloneInput) =>
  accountRequest<AudioVoice>('audio-voice-clones', input, 'POST', { submitCreation: true })
export const previewAudioVoice = (input: VoicePreviewInput) =>
  accountRequest<components['schemas']['AudioTask']>('audio-voice-previews', input, 'POST', {
    submitCreation: true,
  })
export async function uploadVoiceSample(input: VoiceSampleInput, blob: Blob): Promise<VoiceSample> {
  const form = new FormData()
  form.set('input', JSON.stringify(input))
  form.set('file', blob, blob.type === 'audio/wav' ? 'sample.wav' : 'sample.mp3')
  const response = await sessionFetch('/api/v1/audio-voice-samples', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    headers: { 'X-OpenGenCanvas-Request': '1' },
    body: form,
  })
  if (!response.ok) {
    const body = (await response.json().catch(() => ({ error: 'internal_error' }))) as {
      error: string
    }
    throw new APIError(response.status, body.error)
  }
  return response.json() as Promise<VoiceSample>
}
