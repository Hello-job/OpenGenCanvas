import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
import { CreditsPage } from '@/pages/credits/credits-page'
export const Route = createFileRoute('/credits')({
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  validateSearch: (search: Record<string, unknown>): { scopeId?: string } => ({
    scopeId: typeof search.scopeId === 'string' ? search.scopeId : undefined,
  }),
  component: Page,
})
function Page() {
  const { user } = Route.useRouteContext()
  const { scopeId } = Route.useSearch()
  return <CreditsPage user={user} scopeId={scopeId} />
}
