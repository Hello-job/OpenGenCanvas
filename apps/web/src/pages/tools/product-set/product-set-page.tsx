import { ReplicaWorkspace } from './components/generation/replica-workspace'
import type { ReplicaPreset } from './utils/replica-presets'
import { ImageGeneratorPage } from '@/pages/tools/image-generator'
import type { ProductTool } from '@opengencanvas/client/lib/product-set/tools'
import type { User } from '@/lib/auth'

// Keep existing product links in the image workspace when no dedicated preset is selected.
export function ProductSetPage({
  user,
  scopeId,
  preset,
  tool = 'product-set',
}: {
  user: User
  scopeId?: string
  tool?: ProductTool
  preset?: ReplicaPreset
}) {
  if (tool === 'hot-seller-replicate' && preset) {
    return (
      <ReplicaWorkspace
        key={user.id + ':' + scopeId + ':' + preset}
        user={user}
        scopeId={scopeId}
        preset={preset}
      />
    )
  }
  return <ImageGeneratorPage user={user} scopeId={scopeId} initialTemplate={tool} />
}
