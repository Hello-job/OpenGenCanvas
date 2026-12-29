import type { components } from '@opengencanvas/contracts'
import { accountRequest } from '@opengencanvas/client/services/api/auth'
import type { ProductSetPlan } from '@opengencanvas/client/types/image-tool'

export const planProductSet = (
  input: components['schemas']['ProductSetPlanInput'],
  signal?: AbortSignal,
) => accountRequest<ProductSetPlan>('tools/product-set/plan', input, 'POST', { signal })
