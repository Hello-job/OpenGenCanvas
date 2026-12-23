import { createFileRoute } from '@tanstack/react-router'
import { TeamsPage } from '@/pages/teams/teams-page'
export const Route = createFileRoute('/teams/')({ component: Page })
function Page() {
  const { user } = Route.useRouteContext()
  return <TeamsPage user={user} />
}
