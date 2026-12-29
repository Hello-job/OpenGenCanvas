import { afterEach, describe, expect, it, vi } from 'vitest'
import { createStudioSession } from '@/pages/studio/store/studio-session'
import { StudioPersistence } from '@/pages/studio/services/persistence'
import { emptyStudioDocument } from '@/pages/studio/scene/document'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { StudioProject, StudioSaveInput } from '@/types/studio'

const project = (revision = 0): StudioProject => ({
  id: 'project',
  name: 'Scene',
  revision,
  document: emptyStudioDocument(),
  createdAt: '',
  updatedAt: '',
})
afterEach(() => vi.useRealTimers())
describe('studio serial saves', () => {
  it('has no constructor subscriptions and survives a StrictMode effect restart', async () => {
    vi.useFakeTimers()
    const session = createStudioSession('project')
    session.hydrate(project(), [])
    const save = vi
      .fn<(_id: string, input: StudioSaveInput) => Promise<StudioProject>>()
      .mockImplementation(async (_id, input) => ({
        ...project(input.baseRevision + 1),
        name: input.name,
        document: input.document,
      }))
    const transport = {
      save,
      receipt: vi.fn<() => Promise<StudioProject>>(),
      writeDraft: async () => {},
      removeDraft: async () => {},
    }
    const discarded = new StudioPersistence(session, 'user', transport),
      live = new StudioPersistence(session, 'user', transport)
    live.resume()
    live.dispose()
    live.resume()
    session.rename('One observer')
    await vi.advanceTimersByTimeAsync(500)
    expect(save).toHaveBeenCalledTimes(1)
    expect(session.store.getState().mode).toBe('saved')
    live.dispose()
    discarded.dispose()
  })
  it('keeps edits made while a frozen batch is in flight and submits them next', async () => {
    vi.useFakeTimers()
    const session = createStudioSession('project')
    session.hydrate(project(), [])
    const requests: StudioSaveInput[] = [],
      resolvers: ((project: StudioProject) => void)[] = []
    const persistence = new StudioPersistence(session, 'user', {
      save: async (_id, input) => {
        requests.push(input)
        return new Promise((resolve) => resolvers.push(resolve))
      },
      receipt: vi.fn<() => Promise<StudioProject>>(),
      writeDraft: async () => {},
      removeDraft: async () => {},
    })
    session.rename('First')
    const save = persistence.flush()
    await vi.waitFor(() => expect(resolvers).toHaveLength(1))
    session.rename('Second')
    resolvers[0]({ ...project(1), name: 'First' })
    await vi.waitFor(() => expect(resolvers).toHaveLength(2))
    expect(session.store.getState().name).toBe('Second')
    expect(requests[0].name).toBe('First')
    expect(requests[1].name).toBe('Second')
    expect(requests[1].baseRevision).toBe(1)
    resolvers[1]({ ...project(2), name: 'Second' })
    await save
    expect(session.store.getState().mode).toBe('saved')
    persistence.dispose()
  })
  it('retries the exact original request after an unknown response', async () => {
    vi.useFakeTimers()
    const session = createStudioSession('project')
    session.hydrate(project(), [])
    const requests: StudioSaveInput[] = []
    let failed = false
    const persistence = new StudioPersistence(session, 'user', {
      save: async (_id, input) => {
        requests.push(structuredClone(input))
        if (!failed) {
          failed = true
          throw new Error('connection closed')
        }
        return { ...project(input.baseRevision + 1), name: input.name, document: input.document }
      },
      receipt: vi.fn<() => Promise<StudioProject>>(),
      writeDraft: async () => {},
      removeDraft: async () => {},
    })
    session.rename('First')
    await expect(persistence.flush()).rejects.toThrow('connection closed')
    session.rename('Second')
    await persistence.flush()
    expect(requests[1]).toEqual(requests[0])
    expect(requests[2].requestId).not.toBe(requests[0].requestId)
    expect(requests[2].name).toBe('Second')
    persistence.dispose()
  })
  it('blocks writes on conflict and rejects an uncommitted draft from another revision', async () => {
    vi.useFakeTimers()
    const session = createStudioSession('project')
    session.hydrate(project(2), [])
    const save = vi
      .fn<() => Promise<StudioProject>>()
      .mockRejectedValue(new APIError(409, 'studio_revision_changed'))
    const persistence = new StudioPersistence(session, 'user', {
      save,
      receipt: async () => {
        throw new APIError(404, 'not_found')
      },
      writeDraft: async () => {},
      removeDraft: async () => {},
    })
    await expect(
      persistence.recover({
        key: 'old',
        owner: 'user',
        projectId: 'project',
        pageId: 'old',
        name: 'old',
        document: emptyStudioDocument(),
        revision: 1,
        sequence: 1,
        updatedAt: 1,
        pending: {
          input: {
            requestId: 'request',
            baseRevision: 1,
            name: 'old',
            document: emptyStudioDocument(),
          },
          sequence: 1,
        },
      }),
    ).rejects.toThrow('冲突')
    expect(save).not.toHaveBeenCalled()
    session.rename('Conflict')
    await expect(persistence.flush()).rejects.toThrow('场景已有新版本')
    session.rename('Ignored')
    expect(session.store.getState().name).toBe('Conflict')
    await expect(persistence.flush()).rejects.toThrow('场景已有新版本')
    expect(save).toHaveBeenCalledTimes(1)
    persistence.dispose()
  })
})
