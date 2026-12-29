import { teamsMessages } from '@/i18n/messages/teams'
import { CreateTeamDialog } from '@/pages/teams/components/overview/create-team-dialog'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Plus, Users } from 'lucide-react'
import type { User } from '@/lib/auth'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useTeamAction } from '@/pages/teams/hooks/use-team-action'
import { usePanelNavigationGuard } from '@opengencanvas/ui/hooks/use-panel-navigation-guard'
import { listScopes } from '@opengencanvas/client/services/api/teams'

export function TeamOverview({
  user,
  onSelectTeam,
}: {
  user: User
  onSelectTeam: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const action = useTeamAction(user.id)
  const scopes = useQuery({
    queryKey: ['teams', user.id, 'scopes'],
    queryFn: ({ signal }) => listScopes(signal),
    retry: false,
    refetchOnWindowFocus: false,
  })
  usePanelNavigationGuard(() => !action.busy, action.busy)
  const disabled = action.busy || action.conflict || scopes.isError || scopes.isPending
  return (
    <section aria-label={teamsMessages.teamList}>
      <div className="mb-8 flex min-h-9 items-center justify-between gap-3 pr-10">
        <h2 className="font-medium">{teamsMessages.overview}</h2>
        <IconButton
          aria-label={teamsMessages.createTeam}
          disabled={disabled}
          onClick={() => {
            setOpen(true)
          }}
        >
          <Plus />
        </IconButton>
      </div>
      {(action.error || scopes.error) && (
        <div className="mb-3">
          <FormError>{action.error || scopes.error?.message}</FormError>
          <Button
            variant="ghost"
            size="sm"
            disabled={action.busy}
            onClick={() => void action.reload()}
          >
            {teamsMessages.reload}
          </Button>
        </div>
      )}
      {scopes.isPending && <p role="status">{teamsMessages.loading}</p>}
      <nav aria-label={teamsMessages.selectTeam} className="flex flex-col gap-2">
        {scopes.data?.scopes
          .filter((scope) => scope.kind === 'team' && scope.teamId !== null)
          .map((scope) => (
            <Button
              key={scope.id}
              variant="ghost"
              className="h-14 justify-start gap-3 rounded-xl bg-panel px-4"
              onClick={() => onSelectTeam(scope.teamId!)}
            >
              <Users className="size-3.5 shrink-0" aria-hidden />
              <span className="truncate">{scope.name}</span>
              {scope.archived && (
                <span className="text-muted-foreground">{teamsMessages.archived}</span>
              )}
            </Button>
          ))}
      </nav>
      {open && (
        <CreateTeamDialog
          user={user}
          onClose={() => setOpen(false)}
          onCreated={(id) => {
            setOpen(false)
            onSelectTeam(id)
          }}
        />
      )}
    </section>
  )
}
