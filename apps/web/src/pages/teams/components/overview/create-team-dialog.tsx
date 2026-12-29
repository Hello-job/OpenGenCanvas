import { teamsMessages } from '@/i18n/messages/teams'
import { useRef, useState } from 'react'
import type { User } from '@/lib/auth'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { TeamDialog } from '@/pages/teams/components/overview/team-dialog'
import { useTeamAction } from '@/pages/teams/hooks/use-team-action'
import { usePanelNavigationGuard } from '@opengencanvas/ui/hooks/use-panel-navigation-guard'
import { createTeam } from '@opengencanvas/client/services/api/teams'

export function CreateTeamDialog({
  user,
  onClose,
  onCreated,
  restoreFocus,
}: {
  user: User
  onClose: () => void
  onCreated: (id: string) => void
  restoreFocus?: () => void
}) {
  const created = useRef(false)
  const [name, setName] = useState('')
  const [initialId] = useState(() => crypto.randomUUID())
  const draftId = useRef(initialId)
  const action = useTeamAction(user.id)
  usePanelNavigationGuard(() => !action.busy, action.busy)
  const disabled = action.busy || action.conflict
  return (
    <TeamDialog
      title={teamsMessages.createTeam}
      open
      busy={action.busy}
      restoreFocus={
        restoreFocus
          ? () => {
              if (!created.current) restoreFocus()
            }
          : undefined
      }
      dirty={!!name.trim()}
      onClose={onClose}
    >
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault()
          void action.run(
            () => createTeam(draftId.current, name),
            (detail) => {
              created.current = true
              onCreated(detail.team.id)
            },
          )
        }}
      >
        <label htmlFor="team-name">{teamsMessages.teamName}</label>
        <Input
          id="team-name"
          value={name}
          maxLength={80}
          required
          disabled={action.busy}
          onChange={(event) => {
            setName(event.target.value)
            draftId.current = crypto.randomUUID()
          }}
        />
        <FormError>{action.error}</FormError>
        {action.conflict && (
          <Button
            variant="ghost"
            disabled={action.busy}
            onClick={() => {
              void action.reload()
            }}
          >
            {teamsMessages.reload}
          </Button>
        )}
        <PrimaryButton disabled={disabled || !name.trim()}>
          {action.busy ? teamsMessages.creating : teamsMessages.create}
        </PrimaryButton>
      </form>
    </TeamDialog>
  )
}
