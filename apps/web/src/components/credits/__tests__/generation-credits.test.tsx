// @vitest-environment jsdom
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { GenerationCredits } from '../generation-credits'

it.each([
  ['171', '最多预留 171 积分'],
  ['1.25', '预估 1.25 积分'],
  ['342', '2 项合计 预估 300 积分 · 最多预留 342 积分'],
  ['0', '预估 0 积分'],
  ['', '正在估价…'],
  ['', '估价失败'],
])(
  'pairs the lightning icon with a quoted amount (%s) and keeps the accessible estimate',
  (amount, description) => {
    const host = document.createElement('div')
    host.innerHTML = renderToStaticMarkup(
      <GenerationCredits amount={amount} description={description} />,
    )
    expect(host.textContent).toBe(amount)
    expect(host.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(amount ? 1 : 0)
    expect(host.querySelector('[role="status"]')?.getAttribute('aria-label')).toBe(description)
  },
)

it('labels a zero-cost tool without showing the unit', () => {
  const host = document.createElement('div')
  host.innerHTML = renderToStaticMarkup(<GenerationCredits amount="0" />)
  expect(host.textContent).toBe('0')
  expect(host.querySelector('[role="status"]')?.getAttribute('aria-label')).toBe('0 积分')
  expect(host.querySelector('svg')).not.toBeNull()
})
