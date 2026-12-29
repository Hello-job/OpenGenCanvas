// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { estimateCredits } from '@opengencanvas/client/services/api/credits'
import { builtinModels } from '@tests/fixtures/models'
import { GenerationCredits } from '@/components/credits/generation-credits'
import { createCanvasEditor } from '../editor/editor'
import { useCanvasGenerationPrice } from '../hooks/use-canvas-image-data'

vi.mock('@opengencanvas/client/services/api/credits', () => ({
  estimateCredits: vi.fn<typeof estimateCredits>(),
}))

it('updates the image estimate across sizes and models while binding the full hold', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.useFakeTimers()
  const editor = createCanvasEditor(builtinModels)
  editor.session.setState({ scopeId: 'personal:test' })
  editor.commands.add('image', { x: 0, y: 0 })
  const id = editor.read().nodes[0].id
  editor.commands.setModel(id, builtinModels[0].id)
  editor.commands.edit(id, '一只猫')
  const host = document.createElement('div')
  const root = createRoot(host)
  let twoK = '32000000'
  vi.mocked(estimateCredits).mockImplementation(async ({ input }) => {
    if (input.modelId === builtinModels[1].id)
      return { amount: '30000000', reserve: '30000000', reserveOnly: true, quoteId: 'other' }
    return {
      amount: input.parameters.resolution === '2K' ? '24733800' : '41113800',
      imageTierEstimate: input.parameters.resolution === '2K' ? twoK : '52000000',
      estimated: true,
      reserve: '171000000',
      quoteId: 'bound',
    }
  })
  function Price() {
    const { estimatedCredits, cost, binding } = useCanvasGenerationPrice(
      editor,
      id,
      builtinModels,
      true,
      { bindSingle: true },
    )
    return (
      <div data-hold={binding?.amount}>
        <GenerationCredits amount={estimatedCredits} description={cost} />
      </div>
    )
  }
  async function settle() {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400)
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10)
    })
  }
  try {
    await act(async () => root.render(<Price />))
    await settle()
    expect(host.textContent).toBe('约 32')
    expect(host.querySelector('[role="status"]')?.getAttribute('title')).toBe(
      '分档预估 32 积分 · 按用量预估 25 积分 · 最多预留 171 积分',
    )
    await act(async () => {
      editor.commands.setParameter(id, 'resolution', '4K')
    })
    expect(host.textContent).toBe('')
    expect(host.querySelector('[data-hold]')).toBeNull()
    await settle()
    expect(host.textContent).toBe('约 52')
    expect(host.querySelector('[data-hold]')?.getAttribute('data-hold')).toBe('171000000')
    // An admin has changed the quality increment since the first 2K estimate.
    twoK = '37000000'
    await act(async () => {
      editor.commands.setParameter(id, 'resolution', '2K')
    })
    await settle()
    expect(host.textContent).toBe('约 37')
    expect(host.querySelector('[data-hold]')?.getAttribute('data-hold')).toBe('171000000')
    await act(async () => {
      editor.commands.setModel(id, builtinModels[1].id)
    })
    await settle()
    expect(host.textContent).toBe('预占 30')
    expect(host.querySelector('[data-hold]')?.getAttribute('data-hold')).toBe('30000000')
  } finally {
    await act(async () => root.unmount())
    editor.queryClient.clear()
    vi.useRealTimers()
  }
})
