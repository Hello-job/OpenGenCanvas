// @vitest-environment jsdom
import { builtinModels } from '@tests/fixtures/models'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { ToolModelPicker } from '@opengencanvas/ui/components/platform/tool-model-picker'

it('shows model names, keeps duplicate choices distinct and selects the original model', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  const direct: ModelTemplate = {
    ...builtinModels[0],
    name: 'GPT Image 2.6 Flare',
    selection: 'channel',
    channelLabel: 'GPT官方渠道',
    priceTiers: [{ unit: 'expression', reserve: '153000000' }],
  }
  const automatic: ModelTemplate = {
    ...direct,
    id: 'logical',
    revision: 'other',
    selection: 'logical',
    channelLabel: undefined,
  }
  const onSelect = vi.fn<(model: ModelTemplate) => void>()
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  try {
    await act(async () =>
      root.render(
        <ToolModelPicker
          models={[direct, automatic]}
          model={automatic}
          disabled={false}
          onSelect={onSelect}
        />,
      ),
    )
    const input = host.querySelector('input')!
    expect(input.value).toBe('GPT Image 2.6 Flare · 02')
    await act(async () => input.focus())
    const list = document.getElementById(input.getAttribute('aria-controls')!)!
    const rows = list.querySelectorAll<HTMLButtonElement>('[role="option"]')
    expect(rows).toHaveLength(2)
    expect(list.textContent).not.toMatch(/渠道|自动|动态计价|预占|积分/)
    expect(rows[1].getAttribute('aria-selected')).toBe('true')
    await act(async () => rows[0].click())
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(direct)
    expect(input.getAttribute('aria-expanded')).toBe('false')
  } finally {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  }
})
