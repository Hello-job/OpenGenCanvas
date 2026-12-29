import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'

export function trialPriceRevision(id: string, signal: AbortSignal) {
  return accountRequest<{ templateRevision: string }>(
    'admin/credits/prices/' + encodeURIComponent(id) + '/revision',
    undefined,
    'GET',
    { signal },
  )
}

export function listModelTrials(id: string) {
  return accountRequest<components['schemas']['ModelTrial'][]>(`admin/credits/model-trials/${id}`)
}
export function startModelTrial(id: string, input: components['schemas']['ModelTrialInput']) {
  return accountRequest<components['schemas']['ModelTrial']>(
    `admin/credits/model-trials/${id}`,
    input,
  )
}

export function startDraftModelTrial(input: components['schemas']['DraftModelTrialInput']) {
  return accountRequest<components['schemas']['ModelTrial']>(
    'admin/credits/model-trials/draft',
    input,
  )
}
