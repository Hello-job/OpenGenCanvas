import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
import { AssetsPage } from '@/pages/assets/assets-page'
export const Route = createFileRoute('/assets')({
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  validateSearch: (
    s: Record<string, unknown>,
  ): { scopeId?: string; kind?: 'video' | 'audio' | 'image' } => ({
    kind: s.kind === 'video' || s.kind === 'audio' || s.kind === 'image' ? s.kind : undefined,
    scopeId: typeof s.scopeId === 'string' ? s.scopeId : undefined,
  }),
  component: Page,
})
function Page() {
  const { user } = Route.useRouteContext()
  const { scopeId, kind } = Route.useSearch()
  const scope = scopeId ?? `personal:${user.id}`
  return (
    <AssetsPage key={scope + (kind ?? 'image')} initialKind={kind} user={user} scopeId={scope} />
  )
}
