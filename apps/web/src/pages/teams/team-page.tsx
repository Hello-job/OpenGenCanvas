import type { User } from '@/lib/auth'
import { TeamLayout } from '@/pages/teams/components/team-layout'

export function TeamPage({ user, teamId }: { user: User; teamId: string }) {
  return <TeamLayout user={user} teamId={teamId} />
}
