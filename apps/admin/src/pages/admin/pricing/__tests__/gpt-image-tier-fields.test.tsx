// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'
import { GPTImageTierFields } from '../components/estimate-plugins/gpt-image-tier-fields'

it('previews cumulative quality steps and rejects empty or fractional increments', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const host = document.createElement('form')
  const root = createRoot(host)
  function Editor() {
    const [value, set] = useState({
      base: 0,
      mediumStep: 5,
      highStep: 3,
      xhighStep: 11,
      maxStep: 33,
      resolutionStep: 20,
    })
    return <GPTImageTierFields value={value} onChange={set} disabled={false} />
  }
  function row(index: number) {
    return Array.from(host.querySelectorAll('tbody tr')[index].querySelectorAll('td'))
      .slice(1)
      .map((cell) => cell.textContent)
  }
  async function change(label: string, value: string) {
    const input = host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  try {
    await act(async () => root.render(<Editor />))
    expect(row(0)).toEqual(['7', '27', '47'])
    expect(row(4)).toEqual(['59', '79', '99'])
    await change('高质量加分', '')
    expect(host.checkValidity()).toBe(false)
    expect(row(2)).toEqual(['—', '—', '—'])
    await change('高质量加分', '1.5')
    expect(host.checkValidity()).toBe(false)
    await change('高质量加分', '10')
    await change('1K 低质量起价', '10')
    await change('分辨率每升一档加分', '15')
    expect(host.checkValidity()).toBe(true)
    expect(row(2)).toEqual(['25', '40', '55'])
    expect(row(3)).toEqual(['36', '51', '66'])
  } finally {
    await act(async () => root.unmount())
  }
})
