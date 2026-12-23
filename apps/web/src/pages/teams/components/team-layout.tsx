import { useNavigate } from '@tanstack/react-router'
import type { User } from '@/lib/auth'
import { PlatformLayout } from '@/layouts/platform-layout'
import { TeamManagement } from '@/pages/teams/components/members/team-management'

export function TeamLayout({ user, teamId }: { user: User; teamId?: string }) {
  const navigate = useNavigate()
  return (
    <PlatformLayout user={user} scopeId={teamId ? `team:${teamId}` : undefined} contained>
      <TeamManagement
        key={teamId ?? 'overview'}
        user={user}
        initialTeamId={teamId}
        onSelectTeam={(id) => {
          // The panel has already checked local guards, or completed the originating write.
          void (id
            ? navigate({ to: '/teams/$teamId', params: { teamId: id }, ignoreBlocker: true })
            : navigate({ to: '/teams', ignoreBlocker: true }))
        }}
      />
    </PlatformLayout>
  )
}
