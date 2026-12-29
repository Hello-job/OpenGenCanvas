import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getEcommerceAdmin } from '@opengencanvas/client/services/api/ecommerce'

export function useEcommerceAdmin() {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['ecommerce-admin'],
    queryFn: ({ signal }) => getEcommerceAdmin(signal),
    retry: false,
    staleTime: 0,
  })
  const saved = () => {
    void client.invalidateQueries({ queryKey: ['ecommerce-admin'] })
    void client.invalidateQueries({ queryKey: ['ecommerce-tool-models'] })
  }
  return { query, saved }
}
