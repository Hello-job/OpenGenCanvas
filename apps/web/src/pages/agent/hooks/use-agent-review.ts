import { useQuery } from '@tanstack/react-query'
import { getAgentReviewSubject } from '@/pages/agent/services/agent'
import type { components } from '@openmera/contracts'
import type { AgentInteraction } from '@openmera/client/types/agent'

export type ReviewPreview = components['schemas']['AgentReviewPreview']

export function useAgentReview(interaction: AgentInteraction, userId: string, canvasId?: string) {
  return useQuery({
    queryKey: ['agent-review', userId, interaction.id, interaction.revision, canvasId],
    enabled: interaction.kind === 'review' && interaction.status === 'pending',
    retry: false,
    queryFn: () => getAgentReviewSubject(interaction.id, canvasId),
  })
}
