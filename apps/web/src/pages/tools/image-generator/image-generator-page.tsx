import { mediaWorkspaceMessages } from '@/i18n/messages/media-workspace'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { SidebarImageWorkspace } from './components/workspace/sidebar-image-workspace'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PlatformLayout } from '@/layouts/platform-layout'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { listScopes } from '@opengencanvas/client/services/api/teams'
import { productTools, type ProductTool } from '@opengencanvas/client/lib/product-set/tools'
import type { User } from '@/lib/auth'
import { dedicatedImageTools, type DedicatedImageTool } from '@/lib/image-tool/dedicated-tools'
import { ImageRemakeWorkspace } from '@/pages/tools/image-remake/image-remake-workspace'
import type { StudioProduct } from './types'
import { ImageWorkspace } from './components/workspace/image-generator-workspace'

export function ImageGeneratorPage({
  user,
  scopeId: selectedScope,
  initialTemplate,
  studioProject,
  sidebarEntry = false,
}: {
  user: User
  scopeId?: string
  sidebarEntry?: boolean
  studioProject?: StudioProduct
  initialTemplate?: ProductTool | DedicatedImageTool
}) {
  const dedicated = dedicatedImageTools.find((t) => t.id === initialTemplate)
  const scopeId = selectedScope || `personal:${user.id}`
  const scopes = useQuery({
    queryKey: ['teams', user.id, 'scopes'],
    queryFn: ({ signal }) => listScopes(signal),
    retry: false,
  })
  const scope = scopes.data?.scopes.find((item) => item.id === scopeId)
  const [busy, setBusy] = useState(false)
  return (
    <PlatformLayout user={user} contained workspace scopeId={scopeId} scopeDisabled={busy}>
      {scopes.isPending ? (
        <div className="grid flex-1 place-items-center">
          <Spinner aria-label={mediaWorkspaceMessages.loadingScope} />
        </div>
      ) : scopes.isError || !scope ? (
        <div className="p-5">
          <FormError>{scopes.error?.message ?? mediaWorkspaceMessages.scopeUnavailable}</FormError>
          <Button variant="ghost" onClick={() => void scopes.refetch()}>
            {mediaWorkspaceMessages.reload}
          </Button>
        </div>
      ) : sidebarEntry ? (
        <SidebarImageWorkspace
          key={scopeId}
          personal={scopeId === 'personal:' + user.id}
          userId={user.id}
          scopeId={scopeId}
          writable={scope.permissions.write && scope.resourcesAvailable}
          busy={busy}
          onBusy={setBusy}
        />
      ) : dedicated ? (
        <ImageRemakeWorkspace
          tool={dedicated}
          key={scopeId + dedicated.id}
          scopeId={scopeId}
          userId={user.id}
          writable={scope.permissions.write && scope.resourcesAvailable}
          onBusy={setBusy}
        />
      ) : (
        <ImageWorkspace
          key={`${user.id}:${scopeId}:${initialTemplate ?? 'new'}`}
          user={user}
          scopeId={scopeId}
          writable={scope.permissions.write && scope.resourcesAvailable}
          initialTemplate={productTools.find((t) => t.id === initialTemplate)?.id}
          onBusy={setBusy}
          studioProject={studioProject}
        />
      )}
    </PlatformLayout>
  )
}
