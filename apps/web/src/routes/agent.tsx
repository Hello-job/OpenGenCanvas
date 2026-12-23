import { createFileRoute } from '@tanstack/react-router'
import { requireUser } from '@/lib/auth'
import { AgentPage } from '@/pages/agent/agent-page'

export const Route = createFileRoute('/agent')({
  beforeLoad: ({ location }) => requireUser(false, location.pathname + location.searchStr),
  validateSearch: (search: Record<string, unknown>): { session?: string; skill?: string } => ({
    skill: typeof search.skill === 'string' ? search.skill : undefined,
    session: typeof search.session === 'string' ? search.session : undefined,
  }),
  component: Page,
})
function Page() {
  const { user } = Route.useRouteContext()
  const { session, skill } = Route.useSearch()
  return <AgentPage user={user} sessionId={session} initialSkill={skill} />
}
