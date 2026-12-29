import { modelFlow } from '@/i18n/messages/model-flow'
import type { components } from '@opengencanvas/contracts'

export type PollConfig = NonNullable<components['schemas']['MediaManifest']['poll']>

export function samplePoll(): PollConfig {
  return {
    path: '/tasks/{id}',
    idPath: 'data.id',
    statusPath: 'data.status',
    states: {
      queued: 'processing',
      processing: 'processing',
      completed: 'completed',
      failed: 'failed',
    },
  }
}

export function validatePoll(poll: PollConfig) {
  const selector = /^[A-Za-z0-9_-]{1,64}(\.[A-Za-z0-9_-]{1,64}){0,9}$/
  const parts = typeof poll?.path === 'string' ? poll.path.split('{id}') : []
  const entries = Object.entries(poll?.states ?? {})
  if (
    parts.length !== (poll?.idQuery ? 1 : 2) ||
    (poll.idQuery && !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(poll.idQuery)) ||
    !/^([/][A-Za-z0-9_-][A-Za-z0-9_.-]{0,63}){1,10}$/.test(parts.join('id')) ||
    ![poll.idPath, poll.statusPath].every(
      (field) => typeof field === 'string' && selector.test(field),
    ) ||
    entries.length > 32 ||
    entries.some(
      ([from, to]) => !selector.test(from) || !Object.hasOwn(modelFlow.poll.states, to),
    ) ||
    !entries.some(([, to]) => to === 'completed') ||
    !entries.some(([, to]) => to === 'failed')
  ) {
    throw new Error(modelFlow.poll.invalid)
  }
}
