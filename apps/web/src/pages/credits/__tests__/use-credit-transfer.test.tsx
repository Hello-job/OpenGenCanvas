// @vitest-environment jsdom
import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { mutateCredits } from '@opengencanvas/client/services/api/credits'
import { useCreditTransfer } from '@opengencanvas/client/hooks/use-credit-transfer'
vi.mock('@opengencanvas/client/services/api/credits', () => ({
  mutateCredits: vi.fn<typeof mutateCredits>(),
}))
const input = {
  requestId: '44444444-0000-4000-8000-000000000001',
  version: 3,
  amount: '1001',
  reason: '分配',
  memberId: 'member',
}
const cleanups: Array<() => Promise<void>> = []
async function fixture(actor = 'user') {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const root = createRoot(document.createElement('div'))
  let hook!: ReturnType<typeof useCreditTransfer>
  function Probe() {
    const value = useCreditTransfer(actor, 'team:one', false)
    useEffect(() => {
      hook = value
    })
    return null
  }
  await act(async () => root.render(<Probe />))
  let closed = false
  async function close() {
    if (!closed) {
      closed = true
      await act(async () => root.unmount())
    }
  }
  cleanups.push(close)
  return { get: () => hook, close }
}
describe('credit operation recovery', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    sessionStorage.clear()
  })
  afterEach(async () => {
    for (const close of cleanups.splice(0)) await close()
  })
  it('isolates milli-credit journals until ledger verification', async () => {
    const key = 'opengencanvas:credit-operation:user:team:one:false'
    sessionStorage.setItem(key, JSON.stringify(input))
    const hook = await fixture()
    expect(hook.get().journal.legacyId).toBe(input.requestId)
    expect(hook.get().ready).toBe(false)
    await act(async () => {
      await hook.get().run(input)
    })
    expect(mutateCredits).not.toHaveBeenCalled()
    expect(sessionStorage.getItem(key)).toBeTruthy()
    await act(async () => {
      hook.get().journal.acknowledge()
    })
    expect(hook.get().ready).toBe(true)
    expect(sessionStorage.getItem(key)).toBeNull()
  })
  it('restores an unknown response and explicitly retries the exact request', async () => {
    vi.mocked(mutateCredits).mockRejectedValueOnce(new APIError(500, 'internal_error'))
    const first = await fixture()
    expect(first.get().ready).toBe(true)
    await act(async () => {
      await first.get().run(input)
    })
    expect(first.get().pending).toEqual(input)
    await first.close()
    const second = await fixture()
    expect(second.get().pending).toEqual(input)
    expect(mutateCredits).toHaveBeenCalledTimes(1)
    vi.mocked(mutateCredits).mockResolvedValueOnce({
      id: 'operation',
      scopeId: 'team:one',
      actorId: 'user',
      requestId: input.requestId,
      kind: 'allocate',
      reason: '分配',
      version: 4,
      createdAt: '',
    })
    await act(async () => {
      await second.get().run({ ...input, amount: '9999' })
    })
    expect(mutateCredits).toHaveBeenLastCalledWith('team:one', input, false)
    expect(second.get().pending).toBeNull()
  })
  it('pauses a CAS conflict until a successful explicit reload', async () => {
    vi.mocked(mutateCredits).mockRejectedValue(new APIError(409, 'credit_version_changed'))
    const hook = await fixture()
    await act(async () => {
      await hook.get().run(input)
    })
    expect(hook.get().conflict).toBe(true)
    await act(async () => {
      await hook.get().run(input)
    })
    expect(mutateCredits).toHaveBeenCalledTimes(1)
    act(() => hook.get().clearConflict())
    expect(hook.get().conflict).toBe(false)
  })
  it('retains unresolved requests after permissions are revoked and isolates actors', async () => {
    vi.mocked(mutateCredits)
      .mockRejectedValueOnce(new APIError(500, 'internal_error'))
      .mockRejectedValueOnce(new APIError(403, 'scope_forbidden'))
    const hook = await fixture()
    await act(async () => {
      await hook.get().run(input)
    })
    await act(async () => {
      await hook.get().run()
    })
    expect(hook.get().pending).toEqual(input)
    const other = await fixture('other')
    expect(other.get().pending).toBeNull()
  })
})
