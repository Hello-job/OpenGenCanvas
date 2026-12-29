import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { estimateCredits } from '@opengencanvas/client/services/api/credits'
import { describeBudget } from '@/i18n/messages/billing'

export function useAgentBudget(
  user: string,
  enabled: boolean,
  model: { id: string; revision: string } | undefined,
  text: string,
  images: number,
  fileIds: string[],
  effort: string | undefined,
  automatic: boolean,
  canvasText = false,
) {
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const length = Array.from(text.trim()).length
  const [size, setSize] = useState(length)
  useEffect(() => {
    if (length === size) return
    const id = setTimeout(() => setSize(length), 240)
    return () => clearTimeout(id)
  }, [length, size])
  const query = useQuery({
    queryKey: [
      'agent-budget',
      user,
      canvasText,
      requestId,
      model?.id,
      model?.revision,
      size,
      images,
      fileIds,
      effort,
    ],
    queryFn: ({ signal }) =>
      estimateCredits(
        {
          agentBudget: true,
          canvasText: canvasText || undefined,
          agentRequestId: requestId,
          agentPromptLength: size,
          agentFileIds: fileIds,
          agentReasoningEffort: effort,
          referenceCount: images,
          input: {
            modelId: model!.id,
            templateRevision: model!.revision,
            scopeId: 'personal:' + user,
            parameters: {},
            prompt: '',
          },
        },
        signal,
      ),
    enabled: enabled && !!model && length === size,
    retry: false,
    gcTime: 30000,
    staleTime: 0,
  })
  const current = !query.isError && length === size ? query.data : undefined
  const label =
    current && current.budgetPreview ? describeBudget(current, automatic, canvasText) : undefined
  return {
    requestId,
    next: () => setRequestId(crypto.randomUUID()),
    refresh: query.refetch,
    label,
    error: query.isError ? query.error : undefined,
    preview: current?.budgetPreview,
    blocker: label?.blocker,
    shortfall:
      label?.blocker === 'balance' && current?.available !== undefined
        ? { amount: current.minimumBalance ?? current.amount, available: current.available }
        : undefined,
  }
}
