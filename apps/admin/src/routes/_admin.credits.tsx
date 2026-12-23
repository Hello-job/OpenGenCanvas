import { createFileRoute } from '@tanstack/react-router'
import { Route as AdminRoute } from '@/routes/_admin'
import { CreditsAdmin, type CreditView } from '@/pages/admin/billing/credits-page'
export const Route = createFileRoute('/_admin/credits')({
  validateSearch: (search: Record<string, unknown>): { view?: CreditView } => ({
    view:
      search.view === 'sales' ||
      search.view === 'commerce' ||
      search.view === 'finance' ||
      search.view === 'review'
        ? search.view
        : undefined,
  }),
  component: Page,
})
function Page() {
  const { user } = AdminRoute.useRouteContext()
  const { view = 'accounts' } = Route.useSearch()
  const navigate = Route.useNavigate()
  return (
    <CreditsAdmin
      userId={user.id}
      view={view}
      setView={(next) =>
        void navigate({ search: { view: next === 'accounts' ? undefined : next } })
      }
    />
  )
}
