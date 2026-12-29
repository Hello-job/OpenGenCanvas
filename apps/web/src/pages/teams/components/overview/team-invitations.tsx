import { teamsMessages } from '@/i18n/messages/teams'
import { useQuery } from '@tanstack/react-query'
import { Users } from 'lucide-react'
import { usePanelNavigationGuard } from '@opengencanvas/ui/hooks/use-panel-navigation-guard'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { roleLabels } from '@/constants/team-roles'
import { listInvitations, respondInvitation } from '@opengencanvas/client/services/api/teams'
import { useTeamAction } from '@/pages/teams/hooks/use-team-action'
import type { User } from '@/lib/auth'

export function TeamInvitations({ user }: { user: User }) {
  const action = useTeamAction(user.id)
  const invitations = useQuery({
    queryKey: ['teams', user.id, 'inbox'],
    queryFn: ({ signal }) => listInvitations(signal),
    retry: false,
    refetchOnWindowFocus: false,
  })
  usePanelNavigationGuard(() => !action.busy, action.busy)
  const error = action.error || invitations.error?.message
  const disabled = action.busy || action.conflict || invitations.isError
  return (
    <>
      {error && (
        <div className="mb-5 flex items-center gap-3">
          <FormError>{error}</FormError>
          <Button variant="ghost" disabled={action.busy} onClick={() => void action.reload()}>
            {teamsMessages.reload}
          </Button>
        </div>
      )}
      {invitations.data?.invitations.map((invitation) => (
        <div
          key={invitation.id}
          className="mb-4 flex flex-wrap items-center gap-4 border-b border-border py-4"
        >
          <Users className="size-3.5 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate">{invitation.teamName}</span>
          <span className="text-muted-foreground">{roleLabels[invitation.role]}</span>
          <Button
            variant="ghost"
            disabled={disabled}
            onClick={() => void action.run(() => respondInvitation(invitation.id, false))}
          >
            {teamsMessages.declineInvitation}
          </Button>
          <Button
            disabled={disabled}
            onClick={() => void action.run(() => respondInvitation(invitation.id, true))}
          >
            {teamsMessages.acceptInvitation}
          </Button>
        </div>
      ))}
      {invitations.isPending && <p role="status">{teamsMessages.loading}</p>}
      {invitations.isSuccess && !invitations.data.invitations.length && (
        <div className="grid min-h-64 place-items-center text-placeholder">
          <Users className="size-12" aria-hidden />
        </div>
      )}
    </>
  )
}
