import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it, vi } from 'vitest'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'
import { CreditShortfallCard } from '../components/conversation/credit-shortfall-card'
import { RunExecution } from '../components/run/run-execution'

it('uses the required balance as the scale and opens the personal wallet separately', () => {
  const html = renderToStaticMarkup(
    <CreditShortfallCard estimate={{ amount: '20000000', available: '8000000' }} />,
  )
  expect(html.match(/stroke="color-mix\(/g)).toHaveLength(24)
  expect(html).toContain('bg-credit-shortfall')
  expect(html).toContain('>8</span>')
  expect(html).toContain('可用积分不足')
  expect(html).not.toContain('预占')
  expect(html).not.toContain('20 积分')
  expect(html).toContain('还差 12 积分')
  expect(html).toContain('href="/credits"')
  expect(html).toContain('target="_blank"')
})

it('shows the spendable balance and whole-credit top-up without the full reservation', () => {
  const html = renderToStaticMarkup(
    <CreditShortfallCard estimate={{ amount: '146280000000', available: '95707763440' }} />,
  )
  expect(html).toContain('>95,707</span>')
  expect(html).toContain('还差 50,573 积分')
  expect(html).not.toContain('146,280')
  expect(html).not.toContain('95707.76344')
  expect(html).not.toContain('50572.23656')
})

it('keeps the gauge precise and a positive shortfall visible even at one minor unit', () => {
  const html = renderToStaticMarkup(
    <CreditShortfallCard estimate={{ amount: '20000000', available: '19999999' }} />,
  )
  expect(html).toContain('>19</span>')
  expect(html).toContain('差额不足 1 积分')
  expect(html.match(/stroke="color-mix\(/g)).toHaveLength(59)
})

it('distinguishes zero balance from an unquoted rejection', () => {
  const empty = renderToStaticMarkup(
    <CreditShortfallCard estimate={{ amount: '500000', available: '0' }} />,
  )
  expect(empty).toContain('>0</span>')
  expect(empty).toContain('请补充积分后重试')
  const fraction = renderToStaticMarkup(
    <CreditShortfallCard estimate={{ amount: '500000', available: '1' }} />,
  )
  expect(fraction).toContain('>不足 1</span>')
  expect(empty).not.toContain('stroke="color-mix(')
  const unknown = renderToStaticMarkup(<CreditShortfallCard />)
  expect(unknown).toContain('>—</span>')
  expect(unknown).not.toContain('还差')
})

it('preserves recovery actions on a failed turn and prioritizes unknown outcomes', () => {
  const detail = {
    run: { status: 'failed', errorCode: 'credit_insufficient', recoveryAction: 'new_run' },
  } as AgentRunDetail
  const props = {
    detail,
    disabled: false,
    onReload: vi.fn<() => void>(),
    onContinue: vi.fn<() => void>(),
  }
  const failed = renderToStaticMarkup(<RunExecution {...props} />)
  expect(failed).toContain('credit-shortfall-card')
  expect(failed).toContain('重新读取状态')
  expect(failed).toContain('填写继续指令')
  const uncertain = renderToStaticMarkup(<RunExecution {...props} uncertainResult />)
  expect(uncertain).not.toContain('credit-shortfall-card')
  expect(uncertain).toContain('生成结果尚未确认')
})
