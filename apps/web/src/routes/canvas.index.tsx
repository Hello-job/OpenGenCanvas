import { createFileRoute } from '@tanstack/react-router'
import { WorkbenchPage } from '@/pages/workbench/workbench-page'

export const Route = createFileRoute('/canvas/')({
  validateSearch: (s: Record<string, unknown>): { scopeId?: string } => ({
    scopeId: typeof s.scopeId === 'string' ? s.scopeId : undefined,
  }),
  component: Page,
})
function Page() {
  const { user } = Route.useRouteContext()
  const { scopeId } = Route.useSearch()
  return <WorkbenchPage key={scopeId ?? user.id} user={user} scopeId={scopeId} canvasHome />
}
