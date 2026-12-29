import { teamsMessages } from '@/i18n/messages/teams'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Inbox, Plus, Search } from 'lucide-react'
import { usePanelNavigationGuard } from '@opengencanvas/ui/hooks/use-panel-navigation-guard'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { TeamDialog } from '@/pages/teams/components/overview/team-dialog'
import { RoleSelect } from '@/pages/teams/components/members/role-select'
import { roleLabels } from '@/constants/team-roles'
import { useTeamAction } from '@/pages/teams/hooks/use-team-action'
import {
  changeMember,
  getTeam,
  inviteMember,
  revokeInvitation,
  transferTeam,
  updateTeam,
} from '@opengencanvas/client/services/api/teams'
import type { TeamRole } from '@opengencanvas/client/types/teams'
import type { User } from '@/lib/auth'
import { UserAvatar } from '@opengencanvas/ui/components/auth/user-avatar'
import { TeamActionsMenu } from '@/pages/teams/components/overview/team-actions-menu'

export function TeamDetailView({
  user,
  teamId,
  section,
  onLeftTeam,
}: {
  user: User
  teamId: string
  section: 'members' | 'settings'
  onLeftTeam: () => void
}) {
  const confirmAction = useAppConfirmation()

  const action = useTeamAction(user.id)
  const detail = useQuery({
    queryKey: ['teams', user.id, teamId],
    queryFn: ({ signal }) => getTeam(teamId, signal),
    retry: false,
    refetchOnWindowFocus: false,
  })
  const [dialog, setDialog] = useState<'invite' | 'rename' | 'member' | 'pending' | null>(null)
  const [draft, setDraft] = useState('')
  const [initialDraft, setInitialDraft] = useState('')
  const [initialRole, setInitialRole] = useState<TeamRole>('editor')
  const [memberId, setMemberId] = useState('')
  const [search, setSearch] = useState('')
  const [role, setRole] = useState<TeamRole>('editor')
  const [draftVersion, setDraftVersion] = useState(0)
  const data = detail.data
  const disabled = action.busy || action.conflict || detail.isError || detail.isFetching
  const error = action.error || detail.error?.message
  const owner = data?.scope.role === 'owner'
  const manager = data?.scope.permissions.manageMembers
  usePanelNavigationGuard(() => !action.busy, action.busy)
  const selectedMember = data?.members.find((member) => member.userId === memberId)
  return (
    <>
      <div className="mb-8 flex min-h-9 items-center gap-3 pr-10">
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">
          {section === 'members' ? teamsMessages.members : teamsMessages.settings}
        </h2>
        {data?.team.archived && (
          <span className="text-muted-foreground">{teamsMessages.archived}</span>
        )}
        {section === 'settings' && owner && data && (
          <TeamActionsMenu
            label={teamsMessages.teamActions}
            disabled={disabled}
            actions={[
              ...(!data.team.archived
                ? [
                    {
                      label: teamsMessages.rename,
                      onSelect: () => {
                        setDraft(data.team.name)
                        setInitialDraft(data.team.name)
                        setDraftVersion(data.team.version)
                        setDialog('rename')
                      },
                    },
                  ]
                : []),
              {
                label: data.team.archived ? teamsMessages.restore : teamsMessages.archive,
                onSelect: async () => {
                  if (
                    !(await confirmAction(
                      data.team.archived
                        ? teamsMessages.confirmRestore
                        : teamsMessages.confirmArchive,
                    ))
                  )
                    return
                  void action.run(() =>
                    updateTeam(teamId, data.team.version, data.team.name, !data.team.archived),
                  )
                },
              },
            ]}
          />
        )}
        {section === 'members' && manager && data && (
          <PrimaryButton
            disabled={disabled}
            className="h-9 px-3 py-0"
            onClick={() => {
              setDraft('')
              setInitialDraft('')
              setInitialRole('editor')
              setRole('editor')
              setDraftVersion(data.team.version)
              setDialog('invite')
            }}
          >
            <Plus className="size-3.5" />
            {teamsMessages.inviteMembers}
          </PrimaryButton>
        )}
      </div>
      {data && section === 'settings' && (
        <div className="flex items-center gap-4 rounded-xl bg-panel px-4 py-5">
          <span className="text-muted-foreground">{teamsMessages.teamName}</span>
          <span className="min-w-0 flex-1 truncate">{data.team.name}</span>
          {!owner && !data.team.archived && (
            <Button
              variant="ghost"
              disabled={disabled}
              onClick={async () => {
                const self = data.members.find((member) => member.userId === user.id)
                if (!self || !(await confirmAction(teamsMessages.confirmLeave))) return
                void action.run(
                  () => changeMember(teamId, data.team.version, self.userId, self.role, true),
                  onLeftTeam,
                )
              }}
            >
              {teamsMessages.leaveTeam}
            </Button>
          )}
        </div>
      )}
      {section === 'members' && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="relative min-w-40 flex-1 sm:max-w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              aria-label={teamsMessages.searchMembers}
              placeholder={teamsMessages.searchMembers}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              className="pl-9"
            />
          </div>
          {manager && (
            <Button
              variant="ghost"
              className="ml-auto"
              disabled={disabled}
              onClick={() => setDialog('pending')}
            >
              {teamsMessages.pendingInvitations}
              {data?.invitations.length ? ` · ${data.invitations.length}` : ''}
            </Button>
          )}
        </div>
      )}
      {error && (
        <div className="mb-5 flex items-center gap-3">
          <FormError>{error}</FormError>
          <Button
            variant="ghost"
            disabled={action.busy}
            onClick={() => {
              setDialog(null)
              void action.reload()
            }}
          >
            {teamsMessages.reload}
          </Button>
        </div>
      )}
      {detail.isPending && <p role="status">{teamsMessages.loading}</p>}
      {data && section === 'members' && (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm whitespace-nowrap">
              <thead>
                <tr className="border-b border-border text-muted-foreground">
                  <th className="py-3 font-normal">{teamsMessages.members}</th>
                  <th className="px-4 py-3 font-normal">{teamsMessages.permissions}</th>
                  <th className="py-3 font-normal">
                    <span className="sr-only">{teamsMessages.actions}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.members
                  .filter((member) =>
                    member.email.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
                  )
                  .map((member) => {
                    const canManage =
                      manager && member.role !== 'owner' && (owner || member.role !== 'admin')
                    const self = member.userId === user.id
                    return (
                      <tr
                        key={`${member.userId}:${member.version}`}
                        className="border-b border-border"
                      >
                        <td className="py-3">
                          <span className="inline-flex items-center gap-2.5 align-middle">
                            <UserAvatar
                              userId={member.userId}
                              name={member.email}
                              className="size-7"
                              aria-hidden="true"
                            />
                            {member.email}
                          </span>
                          {member.disabled && (
                            <span className="ml-3 text-muted-foreground">
                              {teamsMessages.disabledMember}
                            </span>
                          )}
                        </td>
                        <td className="w-44 px-4 py-3">{roleLabels[member.role]}</td>
                        <td className="py-3">
                          <div className="flex justify-end">
                            <TeamActionsMenu
                              label={`${member.email} 的操作`}
                              disabled={disabled}
                              actions={[
                                ...(canManage
                                  ? [
                                      {
                                        label: teamsMessages.editRole,
                                        onSelect: () => {
                                          setMemberId(member.userId)
                                          setRole(member.role as TeamRole)
                                          setInitialRole(member.role as TeamRole)
                                          setDraftVersion(data.team.version)
                                          setDialog('member')
                                        },
                                      },
                                    ]
                                  : []),
                                ...(owner && !self && !member.disabled && !data.team.archived
                                  ? [
                                      {
                                        label: teamsMessages.transferTeam,
                                        onSelect: async () => {
                                          if (
                                            !(await confirmAction(`将团队转交给 ${member.email}？`))
                                          )
                                            return
                                          void action.run(() =>
                                            transferTeam(teamId, data.team.version, member.userId),
                                          )
                                        },
                                      },
                                    ]
                                  : []),
                                ...(canManage && !self
                                  ? [
                                      {
                                        label: teamsMessages.removeMember,
                                        onSelect: async () => {
                                          if (!(await confirmAction(`移除 ${member.email}？`)))
                                            return
                                          void action.run(() =>
                                            changeMember(
                                              teamId,
                                              data.team.version,
                                              member.userId,
                                              member.role,
                                              true,
                                            ),
                                          )
                                        },
                                      },
                                    ]
                                  : []),
                              ]}
                            />
                          </div>
                        </td>
                      </tr>
                    )
                  })}
              </tbody>
            </table>
          </div>
        </>
      )}
      <TeamDialog
        title={teamsMessages.pendingInvitations}
        open={dialog === 'pending'}
        busy={action.busy}
        onClose={() => setDialog(null)}
      >
        <FormError>{action.error}</FormError>
        {data && (
          <section aria-label={teamsMessages.pendingInvitations}>
            {!data.invitations.length && (
              <div className="grid min-h-36 place-items-center text-placeholder">
                <Inbox className="size-12" aria-hidden />
              </div>
            )}
            {data.invitations.map((invitation) => (
              <div
                key={invitation.id}
                className="flex items-center gap-4 border-b border-border py-4"
              >
                <span className="min-w-0 flex-1 truncate">{invitation.email}</span>
                <span className="text-muted-foreground">{roleLabels[invitation.role]}</span>
                {(owner || invitation.role !== 'admin') && (
                  <Button
                    variant="ghost"
                    disabled={disabled}
                    onClick={async () => {
                      if (
                        !(await confirmAction({
                          title: `撤销发给 ${invitation.email} 的邀请？`,
                          confirmLabel: teamsMessages.revokeInvitation,
                          destructive: true,
                        }))
                      )
                        return
                      await action.run(() =>
                        revokeInvitation(teamId, data.team.version, invitation.id),
                      )
                    }}
                  >
                    {teamsMessages.revoke}
                  </Button>
                )}
              </div>
            ))}
          </section>
        )}
      </TeamDialog>
      <TeamDialog
        title={
          dialog === 'invite'
            ? teamsMessages.inviteMembers
            : dialog === 'member'
              ? teamsMessages.editRole
              : teamsMessages.rename
        }
        open={dialog !== null && dialog !== 'pending'}
        dirty={
          dialog === 'member'
            ? role !== initialRole
            : draft !== initialDraft || (dialog === 'invite' && role !== initialRole)
        }
        busy={action.busy}
        onClose={() => setDialog(null)}
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={async (event) => {
            event.preventDefault()
            if (!data || disabled) return
            if (
              dialog === 'member' &&
              (!selectedMember ||
                !(await confirmAction(`将 ${selectedMember.email} 设为${roleLabels[role]}？`)))
            )
              return
            void action.run(
              () =>
                dialog === 'member'
                  ? changeMember(teamId, draftVersion, memberId, role)
                  : dialog === 'invite'
                    ? inviteMember(teamId, draftVersion, draft, role)
                    : updateTeam(teamId, draftVersion, draft, data.team.archived),
              () => setDialog(null),
            )
          }}
        >
          {dialog === 'member' && selectedMember && (
            <div className="flex items-center gap-2.5">
              <UserAvatar
                userId={selectedMember.userId}
                name={selectedMember.email}
                className="size-7"
                aria-hidden
              />
              <span className="min-w-0 truncate">{selectedMember.email}</span>
            </div>
          )}
          {dialog !== 'member' && (
            <>
              <label htmlFor="team-field">
                {dialog === 'invite' ? teamsMessages.accountEmail : teamsMessages.teamName}
              </label>
              <Input
                id="team-field"
                type={dialog === 'invite' ? 'email' : 'text'}
                value={draft}
                required
                maxLength={dialog === 'invite' ? 254 : 80}
                disabled={action.busy}
                onChange={(event) => setDraft(event.target.value)}
              />
            </>
          )}
          {(dialog === 'invite' || dialog === 'member') && (
            <RoleSelect
              label={dialog === 'member' ? teamsMessages.memberRole : teamsMessages.invitationRole}
              value={role}
              allowAdmin={owner}
              disabled={action.busy}
              onChange={setRole}
            />
          )}
          <FormError>{action.error}</FormError>
          {action.conflict && (
            <Button
              variant="ghost"
              disabled={action.busy}
              onClick={() => {
                setDialog(null)
                void action.reload()
              }}
            >
              {teamsMessages.reload}
            </Button>
          )}
          <PrimaryButton
            disabled={disabled || (dialog === 'member' ? role === initialRole : !draft.trim())}
          >
            {action.busy
              ? teamsMessages.saving
              : dialog === 'invite'
                ? teamsMessages.invite
                : teamsMessages.save}
          </PrimaryButton>
        </form>
      </TeamDialog>
    </>
  )
}
