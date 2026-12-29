import { useQuery } from '@tanstack/react-query'
import { listScopes } from '@opengencanvas/client/services/api/teams'
import type { CatalogGroup } from '@opengencanvas/client/lib/tool-catalog'
import { catalogMessages as copy } from '@/i18n/messages/tool-catalog'
export type UtilityProps = {
  userId: string
  scopeId: string
  category?: CatalogGroup
}
export function useWritableSpace({ userId, scopeId }: UtilityProps) {
  const query = useQuery({
    queryKey: ['teams', userId, 'scopes'],
    queryFn: ({ signal }) => listScopes(signal),
    retry: false,
  })
  const space = query.data?.scopes.find((s) => s.id === scopeId)
  const writable = !!(space?.permissions.write && space.resourcesAvailable && !query.isError)
  return {
    writable,
    error: query.error?.message || (query.isSuccess && !writable ? copy.unavailable : ''),
  }
}
