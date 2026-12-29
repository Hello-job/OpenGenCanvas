import { videoGeneratorMessages } from '@/i18n/messages/video-generator'
import { mediaWorkspaceMessages } from '@/i18n/messages/media-workspace'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { type VideoWorkflow } from '@opengencanvas/client/lib/tool-catalog'
import { type RemakeMode } from '@/lib/video-tool/workflows'
import { VideoExportWorkspace } from './components/workspace/video-export-workspace'
import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { PlatformLayout } from '@/layouts/platform-layout'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { listScopes } from '@opengencanvas/client/services/api/teams'
import type { User } from '@/lib/auth'
import { getVideoReverse } from '@/services/api/video-reverse'
import { readReverseDraft } from '@/lib/video-tool/reverse-draft'
import { VideoRetakeWorkspace } from '@/pages/tools/video-retake/video-retake-workspace'
import { VideoGeneratorWorkspace } from './components/workspace/video-generator-workspace'

export function VideoGeneratorPage({
  user,
  scopeId: selectedScope,
  workflow,
  initialRemakeMode,
  retakeJob,
  reverseRequest,
}: {
  user: User
  scopeId?: string
  workflow?: VideoWorkflow
  retakeJob?: string
  reverseRequest?: string
  initialRemakeMode?: RemakeMode['id']
}) {
  const scopeId = selectedScope || `personal:${user.id}`
  const [busy, setBusy] = useState(false)
  const scopes = useQuery({
    queryKey: ['teams', user.id, 'scopes'],
    queryFn: ({ signal }) => listScopes(signal),
    retry: false,
  })
  const scope = scopes.data?.scopes.find((item) => item.id === scopeId)
  const reverse = useQuery({
    queryKey: ['video-reverse', user.id, scopeId, reverseRequest],
    queryFn: ({ signal }) => getVideoReverse(scopeId, reverseRequest!, signal),
    enabled: !!reverseRequest && !!scope?.permissions.read,
    refetchOnMount: 'always',
    retry: false,
  })
  return (
    <PlatformLayout user={user} contained workspace scopeId={scopeId} scopeDisabled={busy}>
      {scopes.isPending ? (
        <div className="grid flex-1 place-items-center">
          <Spinner aria-label={mediaWorkspaceMessages.loadingScope} />
        </div>
      ) : !scope || scopes.isError || (reverseRequest && !scope.permissions.read) ? (
        <div className="p-5">
          <FormError>{scopes.error?.message ?? mediaWorkspaceMessages.scopeUnavailable}</FormError>
          <Button variant="ghost" onClick={() => void scopes.refetch()}>
            {mediaWorkspaceMessages.reload}
          </Button>
        </div>
      ) : reverseRequest &&
        (reverse.isPending ||
          reverse.isError ||
          reverse.data?.status !== 'succeeded' ||
          !reverse.data.prompt?.trim()) ? (
        <div className="p-5">
          {reverse.isPending ? (
            <Spinner aria-label={videoGeneratorMessages.loadingReverse} />
          ) : (
            <>
              <FormError>
                {reverse.error?.message || videoGeneratorMessages.reverseUnavailable}
              </FormError>
              <Button variant="secondary" onClick={() => void reverse.refetch()}>
                {mediaWorkspaceMessages.reload}
              </Button>
            </>
          )}
        </div>
      ) : workflow === 'retake' ? (
        <VideoRetakeWorkspace
          key={scopeId}
          userId={user.id}
          scopeId={scopeId}
          job={retakeJob}
          writable={scope.permissions.write && scope.resourcesAvailable}
          onBusyChange={setBusy}
        />
      ) : workflow === 'reframe' || workflow === 'trim' || workflow === 'frame' ? (
        <VideoExportWorkspace
          key={scopeId + workflow}
          userId={user.id}
          scopeId={scopeId}
          workflow={workflow}
          writable={scope.permissions.write && scope.resourcesAvailable}
          onBusyChange={setBusy}
        />
      ) : (
        <VideoGeneratorWorkspace
          key={`${user.id}:${scopeId}:${workflow}:${reverseRequest ?? ''}`}
          initialPrompt={
            reverseRequest && reverse.data?.prompt
              ? readReverseDraft(user.id, scopeId, reverseRequest, reverse.data.prompt)
              : undefined
          }
          workflow={workflow}
          initialRemakeMode={initialRemakeMode}
          user={user}
          scopeId={scopeId}
          writable={scope.permissions.write && scope.resourcesAvailable}
          onBusyChange={setBusy}
        />
      )}
    </PlatformLayout>
  )
}
