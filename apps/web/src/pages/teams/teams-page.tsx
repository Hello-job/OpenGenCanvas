import type { User } from '@/lib/auth'
import { TeamLayout } from '@/pages/teams/components/team-layout'

export function TeamsPage({ user }: { user: User }) {
  return <TeamLayout user={user} />
}
