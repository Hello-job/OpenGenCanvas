import { teamsMessages } from '@/i18n/messages/teams'
import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, Inbox, Settings2, Users, Wallet } from 'lucide-react'
import type { User } from '@/lib/auth'
import { cn } from '@opengencanvas/ui/lib/utils'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { SettingsPanelLayout } from '@/layouts/settings-panel-layout'
import { CreditLedger } from '@opengencanvas/ui/components/credits/credit-ledger'
import { PanelNavigationGuardContext } from '@opengencanvas/ui/hooks/use-panel-navigation-guard'
import { getTeam } from '@opengencanvas/client/services/api/teams'
import { TeamDetailView } from '@/pages/teams/components/members/team-detail-view'
import { TeamInvitations } from '@/pages/teams/components/overview/team-invitations'
import { TeamOverview } from '@/pages/teams/components/overview/team-overview'

type Section = 'members' | 'credits' | 'settings' | 'overview' | 'inbox'
type Props = {
  user: User
  initialTeamId?: string
  onSelectTeam?: (teamId?: string) => void
  onClose?: () => void
  restoreFocus?: () => void
}

export function TeamManagement({
  user,
  initialTeamId,
  onSelectTeam,
  onClose,
  restoreFocus,
}: Props) {
  const [teamId, setTeamId] = useState(initialTeamId)
  const [section, setSection] = useState<Section>(initialTeamId ? 'members' : 'overview')
  const [guards] = useState(() => new Set<() => boolean | Promise<boolean>>())
  const transitioning = useRef(false)
  const team = useQuery({
    queryKey: ['teams', user.id, teamId ?? ''],
    queryFn: ({ signal }) => getTeam(teamId!, signal),
    enabled: !!teamId,
    retry: false,
    refetchOnWindowFocus: false,
  })
  async function request(change: () => void) {
    if (transitioning.current) return
    transitioning.current = true
    try {
      for (const guard of guards) if (!(await guard())) return
      change()
    } finally {
      transitioning.current = false
    }
  }
  function selectTeam(id?: string) {
    setTeamId(id)
    setSection(id ? 'members' : 'overview')
    onSelectTeam?.(id)
  }
  const items = teamId
    ? [
        { id: 'members' as const, label: teamsMessages.members, icon: Users },
        { id: 'credits' as const, label: teamsMessages.credits, icon: Wallet },
        { id: 'settings' as const, label: teamsMessages.settings, icon: Settings2 },
      ]
    : [
        { id: 'overview' as const, label: teamsMessages.overview, icon: Users },
        { id: 'inbox' as const, label: teamsMessages.incomingInvitations, icon: Inbox },
      ]
  return (
    <PanelNavigationGuardContext.Provider value={guards}>
      <SettingsPanelLayout
        title={teamsMessages.title}
        navigationLabel={teamsMessages.navigationLabel}
        onClose={onClose ? () => void request(onClose) : undefined}
        restoreFocus={restoreFocus}
        navigation={
          <>
            {items.map(({ id, label, icon: Icon }) => (
              <Button
                key={id}
                variant="ghost"
                aria-current={section === id ? 'page' : undefined}
                className={cn(
                  'shrink-0 justify-start gap-2.5 px-3',
                  section === id && 'bg-nav-active text-nav-active-foreground hover:bg-nav-active',
                )}
                onClick={() => {
                  if (section !== id) void request(() => setSection(id))
                }}
              >
                <Icon className="size-3.5" />
                {label}
              </Button>
            ))}
          </>
        }
        sidebarFooter={
          teamId && (
            <div className="mt-3 flex items-center gap-2 sm:mt-auto sm:flex-col sm:items-stretch sm:pt-6">
              <span
                className="min-w-0 flex-1 truncate px-3 text-sm text-muted-foreground sm:flex-none"
                title={team.data?.team.name}
              >
                {team.data?.team.name}
              </span>
              <Button
                variant="ghost"
                className="shrink-0 justify-start gap-2.5 px-3 text-muted-foreground"
                onClick={() => void request(() => selectTeam())}
              >
                <ArrowLeft className="size-3.5" />
                {teamsMessages.allTeams}
              </Button>
            </div>
          )
        }
      >
        {section === 'overview' && <TeamOverview user={user} onSelectTeam={selectTeam} />}
        {section === 'inbox' && (
          <>
            <h2 className="mb-8 pr-10 text-sm font-medium">{teamsMessages.incomingInvitations}</h2>
            <TeamInvitations user={user} />
          </>
        )}
        {teamId && (section === 'members' || section === 'settings') && (
          <TeamDetailView
            key={`${teamId}:${section}`}
            user={user}
            teamId={teamId}
            section={section}
            onLeftTeam={() => selectTeam()}
          />
        )}
        {teamId && section === 'credits' && (
          <>
            <h2 className="mb-8 pr-10 text-sm font-medium">{teamsMessages.credits}</h2>
            <CreditLedger key={teamId} userId={user.id} scopeId={`team:${teamId}`} />
          </>
        )}
      </SettingsPanelLayout>
    </PanelNavigationGuardContext.Provider>
  )
}
