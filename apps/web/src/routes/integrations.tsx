import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
import { IntegrationsPage } from '@/pages/integrations/integrations-page'

export const Route = createFileRoute('/integrations')({
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  validateSearch: (
    search: Record<string, unknown>,
  ): { feishu?: 'connected' | 'failed'; request?: string } => ({
    request:
      typeof search.request === 'string' && /^[0-9a-f]{64}$/.test(search.request)
        ? search.request
        : undefined,
    feishu: search.feishu === 'connected' || search.feishu === 'failed' ? search.feishu : undefined,
  }),
  component: Page,
})
function Page() {
  const { user } = Route.useRouteContext()
  const { feishu, request } = Route.useSearch()
  return <IntegrationsPage userId={user.id} outcome={feishu} requestId={request} />
}
