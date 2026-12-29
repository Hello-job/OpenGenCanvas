import { useQuery } from '@tanstack/react-query'
import type { AgentMediaRequest } from '@opengencanvas/client/types/agent'
import { estimateCredits } from '@opengencanvas/client/services/api/credits'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'
import { combineEstimates } from '@/services/api/media-estimates'
import { billing } from '@/i18n/messages/billing'

export function MediaEstimate({ requests, user }: { requests: AgentMediaRequest[]; user: string }) {
  const query = useQuery({
    queryKey: ['media-approval-estimate', user, requests.map((r) => [r.id, r.revision])],
    queryFn: ({ signal }) =>
      Promise.all(
        requests.map((r) => {
          const ids = r.inputAssetIds ?? []
          return estimateCredits(
            {
              input: {
                modelId: r.modelId,
                templateRevision: r.modelRevision,
                prompt: r.prompt,
                scopeId: 'personal:' + user,
                parameters: r.parameters,
                inputAssetIds: ids,
              },
              mediaRequestId: r.id,
              referenceCount: ids.length,
            },
            signal,
          )
        }),
      ),
    retry: false,
  })
  const items = query.isError ? undefined : query.data
  const total = items?.length ? combineEstimates(items) : null
  return (
    <div className="mx-2 text-sm text-muted-foreground" role="status">
      {!total ? (
        query.isPending ? (
          billing.mediaPending
        ) : (
          billing.mediaMissing
        )
      ) : (
        <details>
          <summary className="cursor-pointer">
            个人空间 · {requests.length} 项合计{total.reserve ? '最多预占' : '预计'}{' '}
            {formatCredits(total.reserve ?? total.amount)} 积分
          </summary>
          {items?.map((item, i) => (
            <div key={requests[i].id}>
              {i + 1}. {requests[i].modelName} · {item.reserve ? '最多预占' : '预计'}{' '}
              {formatCredits(item.reserve ?? item.amount)} 积分
            </div>
          ))}
          {billing.mediaSettlement}
        </details>
      )}
    </div>
  )
}
