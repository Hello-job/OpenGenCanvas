import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
import { AccountForm } from '@/pages/auth/account-page'
export const Route = createFileRoute('/account')({
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  component: Account,
})
function Account() {
  const { user } = Route.useRouteContext()
  return <AccountForm user={user} />
}
