import { accountRequest } from '@opengencanvas/client/services/api/auth'
import type {
  EcommerceAdminPage,
  EcommerceConfig,
  EcommerceConfigInput,
  EcommercePublicPage,
} from '@opengencanvas/client/types/ecommerce'
import type { ProductTool } from '@opengencanvas/client/lib/product-set/tools'

export const getEcommerceConfiguration = (signal?: AbortSignal) =>
  accountRequest<EcommercePublicPage>('tools/ecommerce/configuration', undefined, 'GET', { signal })

export const getEcommerceAdmin = (signal?: AbortSignal) =>
  accountRequest<EcommerceAdminPage>('admin/ecommerce-tools', undefined, 'GET', { signal })

export async function saveEcommerceConfig(tool: ProductTool, input: EcommerceConfigInput) {
  const value = await accountRequest<EcommerceConfig>(`admin/ecommerce-tools/${tool}`, input, 'PUT')
  if (
    value.tool !== tool ||
    value.version !== input.version + 1 ||
    value.modelId !== input.modelId ||
    value.enabled !== input.enabled ||
    value.templateRevision !== input.templateRevision
  )
    throw new Error('保存结果不完整，请重新载入核对')
  return value
}
