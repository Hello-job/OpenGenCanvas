import { accountRequest } from '@opengencanvas/client/services/api/auth'
import type {
  ResourceScope,
  TeamDetail,
  TeamInvitation,
  TeamRole,
} from '@opengencanvas/client/types/teams'
export const listScopes = (signal?: AbortSignal) =>
  accountRequest<{ scopes: ResourceScope[] }>('scopes', undefined, 'GET', { signal })
export const getTeam = (id: string, signal?: AbortSignal) =>
  accountRequest<TeamDetail>(`teams/${id}`, undefined, 'GET', { signal })
export const createTeam = (id: string, name: string) =>
  accountRequest<TeamDetail>(`teams/${id}`, { name }, 'PUT')
export const updateTeam = (id: string, version: number, name: string, archived: boolean) =>
  accountRequest(`teams/${id}`, { name, archived, version }, 'PATCH')
export const inviteMember = (id: string, version: number, email: string, role: TeamRole) =>
  accountRequest(`teams/${id}/invitations`, { email, role, version })
export const changeMember = (
  id: string,
  version: number,
  user: string,
  role: string,
  remove = false,
) => accountRequest(`teams/${id}/members/${user}`, { role, remove, version }, 'PATCH')
export const transferTeam = (id: string, version: number, userId: string) =>
  accountRequest(`teams/${id}/transfer`, { userId, version })
export const revokeInvitation = (id: string, version: number, invitation: string) =>
  accountRequest(`teams/${id}/invitations/${invitation}/revoke`, { version })
export const listInvitations = (signal?: AbortSignal) =>
  accountRequest<{ invitations: TeamInvitation[] }>('team-invitations', undefined, 'GET', {
    signal,
  })
export const respondInvitation = (id: string, accept: boolean) =>
  accountRequest(`team-invitations/${id}/respond`, { accept })
