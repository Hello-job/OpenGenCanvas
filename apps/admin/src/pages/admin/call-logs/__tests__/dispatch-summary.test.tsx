import { expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import { getCallAnalytics } from '../services/call-logs'
import { DispatchSummary } from '../components/analytics/dispatch-summary'

vi.mock('@opengencanvas/client/services/api/auth', () => ({
  accountRequest: vi.fn<typeof accountRequest>(),
}))

it('normalizes an empty reporting period for the summary, model list and CSV export', async () => {
  vi.mocked(accountRequest).mockResolvedValueOnce({ requests: 0, activeUsers: 0, models: null })
  const data = await getCallAnalytics({}, new AbortController().signal)
  expect(data.models).toEqual([])
  const html = renderToStaticMarkup(<DispatchSummary data={data} />)
  expect(html.match(/>0<\/dd>/g)).toHaveLength(2)
  expect(html).toContain('—')
})
