import { ImageGeneratorPage } from '@/pages/tools/image-generator'
import type { ProductTool } from '@openmera/client/lib/product-set/tools'
import type { User } from '@/lib/auth'

// Keep legacy deep links and their resource space; all tools now share the image workspace.
export function ProductSetPage({
  user,
  scopeId,
  tool = 'product-set',
}: {
  user: User
  scopeId?: string
  tool?: ProductTool
}) {
  return <ImageGeneratorPage user={user} scopeId={scopeId} initialTemplate={tool} />
}
