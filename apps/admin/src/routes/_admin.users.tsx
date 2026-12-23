import { createFileRoute } from '@tanstack/react-router'
import { Route as AdminRoute } from '@/routes/_admin'
import { UsersAdmin } from '@/pages/admin/users/users-page'
export const Route = createFileRoute('/_admin/users')({ component: Page })
function Page() {
  const { user } = AdminRoute.useRouteContext()
  return <UsersAdmin self={user} />
}
