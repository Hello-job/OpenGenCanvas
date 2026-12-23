import type { components } from '@openmera/contracts'
import { accountRequest } from '@openmera/client/services/api/auth'
import type { ProductSetPlan } from '@openmera/client/types/image-tool'

export const planProductSet = (
  input: components['schemas']['ProductSetPlanInput'],
  signal?: AbortSignal,
) => accountRequest<ProductSetPlan>('tools/product-set/plan', input, 'POST', { signal })
