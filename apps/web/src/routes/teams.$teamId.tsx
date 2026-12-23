import { createFileRoute } from '@tanstack/react-router'
import { TeamPage } from '@/pages/teams/team-page'
export const Route = createFileRoute('/teams/$teamId')({ component: Page })
function Page() {
  const { user } = Route.useRouteContext()
  const { teamId } = Route.useParams()
  return <TeamPage key={teamId} user={user} teamId={teamId} />
}
