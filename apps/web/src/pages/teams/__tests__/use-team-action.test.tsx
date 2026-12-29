// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it, vi } from 'vitest'
import { useTeamAction } from '@/pages/teams/hooks/use-team-action'
import { APIError } from '@opengencanvas/client/services/api/auth'

async function fixture() {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const root = createRoot(document.createElement('div'))
  let hook!: ReturnType<typeof useTeamAction>
  function Probe() {
    const value = useTeamAction('actor-a')
    useEffect(() => {
      hook = value
    })
    return null
  }
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    ),
  )
  return {
    get: () => hook,
    client,
    close: async () => {
      await act(async () => root.unmount())
      client.clear()
    },
  }
}
it('blocks duplicate mutations while the original response is unknown', async () => {
  const f = await fixture()
  try {
    let resolve!: () => void
    const response = new Promise<void>((done) => {
      resolve = done
    })
    const work = vi.fn<() => Promise<void>>(() => response)
    let first!: Promise<void>
    await act(async () => {
      first = f.get().run(work)
      await f.get().run(work)
    })
    expect(f.get().busy).toBe(true)
    expect(work).toHaveBeenCalledTimes(1)
    await act(async () => {
      resolve()
      await first
    })
    expect(f.get().busy).toBe(false)
  } finally {
    await f.close()
  }
})
it('never retries a stale permission write and requires an explicit reload', async () => {
  const f = await fixture()
  try {
    const work = vi
      .fn<() => Promise<void>>()
      .mockRejectedValue(new APIError(409, 'team_version_changed'))
    await act(async () => {
      await f.get().run(work)
    })
    expect(work).toHaveBeenCalledTimes(1)
    expect(f.get().conflict).toBe(true)
    await act(async () => {
      await f.get().run(work)
    })
    expect(work).toHaveBeenCalledTimes(1)
    await act(async () => {
      await f.get().reload()
    })
    work.mockResolvedValue(undefined)
    await act(async () => {
      await f.get().run(work)
    })
    expect(work).toHaveBeenCalledTimes(2)
  } finally {
    await f.close()
  }
})
it('only invalidates this actor’s teams and keeps a failed reload blocked', async () => {
  const f = await fixture()
  try {
    const invalidate = vi.spyOn(f.client, 'invalidateQueries').mockResolvedValue()
    await act(async () => {
      await f.get().run(async () => {})
    })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['teams', 'actor-a'] })
    await act(async () => {
      await f.get().run(async () => {
        throw new APIError(409, 'team_version_changed')
      })
    })
    vi.spyOn(f.client, 'refetchQueries').mockRejectedValue(new Error('offline'))
    await act(async () => {
      await f.get().reload()
    })
    expect(f.get().conflict).toBe(true)
    expect(f.get().error).toBe('offline')
  } finally {
    await f.close()
  }
})
