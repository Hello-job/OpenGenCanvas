import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
import { ExplorePage } from '@/pages/explore/explore-page'
export const Route = createFileRoute('/explore')({
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  validateSearch: (s: Record<string, unknown>): { scopeId?: string } => ({
    scopeId: typeof s.scopeId === 'string' ? s.scopeId : undefined,
  }),
  component: Page,
})
function Page() {
  const { user } = Route.useRouteContext()
  const { scopeId } = Route.useSearch()
  const scope = scopeId ?? `personal:${user.id}`
  return <ExplorePage key={scope} user={user} scopeId={scope} />
}
