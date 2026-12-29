import { expect, it } from 'vitest'
import { mediaFollowupModes } from '@/pages/agent/utils/media-followup'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'

it('offers only safe per-output operations, excluding active, unknown and unsaved results', () => {
  const source = {
    status: 'approved',
    generationTaskId: 'task',
    canvasId: 'canvas',
    canvasResultState: 'saved',
  } as AgentMediaRequest
  const modes = (status: string, canvasResultState = 'saved') =>
    mediaFollowupModes({
      ...source,
      canvasResultState,
      generation: { status },
    } as AgentMediaRequest)
  expect(modes('succeeded')).toEqual(['revise', 'redo'])
  expect(modes('failed')).toEqual(['retry'])
  for (const status of ['uncertain', 'queued', 'submitting', 'processing', 'saving'])
    expect(modes(status)).toEqual([])
  for (const state of ['waiting', 'deleted', 'superseded'])
    expect(modes('succeeded', state)).toEqual([])
  expect(mediaFollowupModes({ ...source, status: 'pending' })).toEqual([])
})
