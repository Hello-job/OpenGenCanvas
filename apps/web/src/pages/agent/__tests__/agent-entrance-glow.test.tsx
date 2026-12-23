// @vitest-environment jsdom
import { act, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AgentEntranceGlow } from '@/pages/agent/components/workspace/agent-entrance-glow'

vi.mock('@/components/ui/gradient-floor', () => ({
  GradientFloor: () => <div data-slot="gradient-floor" />,
}))

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  localStorage.clear()
  host = document.createElement('div')
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function openAgent(userId?: string) {
  await act(async () => {
    root.render(
      <StrictMode>{userId && <AgentEntranceGlow key={userId} userId={userId} />}</StrictMode>,
    )
  })
  return host.querySelector('[data-slot="gradient-floor"]')
}

it('plays on the first opening for each account and stays off after remounting', async () => {
  expect(await openAgent('first-user')).not.toBeNull()
  await openAgent()
  expect(await openAgent('first-user')).toBeNull()
  expect(await openAgent('second-user')).not.toBeNull()
  expect(await openAgent('first-user')).toBeNull()
})

it('skips the glow when the viewing record cannot be saved', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Storage full', 'QuotaExceededError')
  })
  expect(await openAgent('first-user')).toBeNull()
})
