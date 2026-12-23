import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
import { creationMode, type CreationMode } from '@/lib/workbench/modes'
import { WorkbenchPage } from '@/pages/workbench/workbench-page'

export const Route = createFileRoute('/workbench')({
  validateSearch: (search: Record<string, unknown>): { scopeId?: string; mode?: CreationMode } => ({
    mode: creationMode(search.mode),
    scopeId: typeof search.scopeId === 'string' ? search.scopeId : undefined,
  }),
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  component: Page,
})

function Page() {
  const { user } = Route.useRouteContext()
  const { scopeId, mode } = Route.useSearch()
  return (
    <WorkbenchPage
      key={scopeId ?? `personal:${user.id}`}
      user={user}
      scopeId={scopeId}
      mode={mode}
    />
  )
}
