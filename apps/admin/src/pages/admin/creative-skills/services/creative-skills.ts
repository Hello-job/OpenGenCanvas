import { accountRequest } from '@openmera/client/services/api/auth'
import type { AdminCreativeSkill, SkillPresentationInput } from '@openmera/client/types/agent'

export const getAdminCreativeSkills = () =>
  accountRequest<{ skills: AdminCreativeSkill[] }>('admin/agent/skills')

export const updateSkillPresentation = (id: string, input: SkillPresentationInput) =>
  accountRequest<AdminCreativeSkill>(`admin/agent/skills/${encodeURIComponent(id)}`, input, 'PUT')
