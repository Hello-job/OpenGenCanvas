import { expect, it, vi } from 'vitest'
import { estimateCredits } from '@opengencanvas/client/services/api/credits'
import { combineEstimates, estimateOutputs } from '@/services/api/media-estimates'
vi.mock('@opengencanvas/client/services/api/credits', () => ({
  estimateCredits: vi.fn<typeof estimateCredits>(),
}))
it('prices each output with the submitted batch id and its own zero-based slot', async () => {
  const mediaRequestId = crypto.randomUUID()
  vi.mocked(estimateCredits).mockImplementation(async ({ batchIndex }) => ({
    amount: batchIndex! % 2 ? '5000000' : '3000000',
  }))
  const estimate = await estimateOutputs(
    {
      mediaRequestId,
      input: {
        scopeId: 'personal:test',
        modelId: 'm',
        templateRevision: 'v',
        parameters: {},
        prompt: 'p',
      },
      referenceCount: 0,
    },
    4,
    new AbortController().signal,
  )
  expect(estimate.amount).toBe('16000000')
  expect(
    vi
      .mocked(estimateCredits)
      .mock.calls.map(([input]) => [input.mediaRequestId, input.batchIndex]),
  ).toEqual([0, 1, 2, 3].map((i) => [mediaRequestId, i]))
})
it('shows the complete hold when only one slot lacks a usage estimate', () => {
  expect(
    combineEstimates([
      { amount: '1' },
      { amount: '4', reserve: '8' },
      { amount: '3', reserve: '3', reserveOnly: true },
    ]),
  ).toMatchObject({ amount: '12', reserve: '12', reserveOnly: true })
})
it('sums display tiers independently from usage and holds only for a fully tiered batch', () => {
  const slot = {
    amount: '24733800',
    imageTierEstimate: '32000000',
    reserve: '171000000',
    estimated: true,
  }
  expect(combineEstimates([slot, slot])).toMatchObject({
    amount: '49467600',
    imageTierEstimate: '64000000',
    reserve: '342000000',
  })
  expect(combineEstimates([slot, { amount: '1000000' }]).imageTierEstimate).toBeUndefined()
  expect(combineEstimates([slot, { ...slot, reserveOnly: true }]).imageTierEstimate).toBeUndefined()
})
