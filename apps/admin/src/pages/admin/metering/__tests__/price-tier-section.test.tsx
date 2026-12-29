// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { PriceTierSection } from '../components/price-tier-section'

it('keeps collapsed tiers mounted and reveals the field that prevents submission', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const host = document.createElement('div')
  const root = createRoot(host)
  try {
    await act(async () =>
      root.render(
        <form>
          <PriceTierSection title="档位 1" scope="生成" last={false}>
            <input type="number" min={1} defaultValue="0" />
          </PriceTierSection>
          <PriceTierSection title="档位 2" scope="编辑" last>
            <input type="number" min={1} defaultValue="1" />
          </PriceTierSection>
        </form>,
      ),
    )
    const [first, last] = host.querySelectorAll('details')
    expect(first.open).toBe(false)
    expect(last.open).toBe(true)
    expect(host.querySelector('form')!.checkValidity()).toBe(false)
    expect(first.open).toBe(true)
    const input = first.querySelector('input')!
    input.value = '2'
    first.open = false
    expect(host.querySelector('form')!.checkValidity()).toBe(true)
    expect(input.value).toBe('2')
  } finally {
    await act(async () => root.unmount())
    vi.unstubAllGlobals()
  }
})
