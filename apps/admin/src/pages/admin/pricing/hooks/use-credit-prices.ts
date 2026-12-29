import { getPricingPolicy } from '../services/provider-pricing'
import { useQuery } from '@tanstack/react-query'
import { listCreditPrices } from '@opengencanvas/client/services/api/credits'

export function useCreditPrices(userId: string) {
  return useQuery({
    queryKey: ['admin-credit-prices', userId],
    refetchOnMount: 'always',
    queryFn: ({ signal }) => listCreditPrices(signal),
    retry: false,
    refetchOnWindowFocus: false,
  })
}

export function usePricingPolicy() {
  return useQuery({
    queryKey: ['admin-credit-pricing-policy'],
    queryFn: ({ signal }) => getPricingPolicy(signal),
    retry: false,
    refetchOnWindowFocus: false,
  })
}
