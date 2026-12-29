import { loginDestination, loginReturnTo } from '@opengencanvas/client/lib/auth/login-redirect'
import { createFileRoute, redirect } from '@tanstack/react-router'
import { LoginForm } from '@/pages/auth/login-page'
import { currentUser } from '@/lib/auth'
export const Route = createFileRoute('/login')({
  validateSearch: (search: Record<string, unknown>): { returnTo?: string } => ({
    returnTo: loginReturnTo(search.returnTo),
  }),
  beforeLoad: async ({ search }) => {
    if (await currentUser()) throw redirect({ href: loginDestination(search.returnTo) })
  },
  component: Page,
})
function Page() {
  const { returnTo } = Route.useSearch()
  return <LoginForm returnTo={returnTo} />
}
