import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useCallback, useState } from 'react'
import { useNavigate, useBlocker } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { listScopes } from '@opengencanvas/client/services/api/teams'
import type { CatalogGroup } from '@opengencanvas/client/lib/tool-catalog'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import { PlatformLayout } from '@/layouts/platform-layout'
import { VideoGeneratorWorkspace } from '@/pages/tools/video-generator'
import { CatalogBackLink, ToolCatalog } from '@/pages/tools/catalog'
import type { User } from '@/lib/auth'
import type { VideoAsset } from '@/types/video-tool'
import { imageToolReuseSettings } from '@/lib/image-tool/generation'
import { getImageToolInput } from '@/lib/image-tool/services/image-tool'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { isRegionEditPrompt } from '@/lib/image-tool/edit-regions'
import { SmartEditEntry } from './smart-edit-entry'
import { ImageRegionEditor } from './image-region-editor'

export type EditSource = { kind: 'image'; asset: ImageAsset } | { kind: 'video'; asset: VideoAsset }

export function SmartEditPage({
  user,
  scopeId,
  category,
  mixed,
  job,
}: {
  user: User
  scopeId: string
  category?: CatalogGroup
  job?: string
  mixed: boolean
}) {
  const navigate = useNavigate()
  const [source, setSource] = useState<EditSource>()
  const [busy, setBusy] = useState(false)
  useBlocker({ shouldBlockFn: () => busy, enableBeforeUnload: busy })
  const scopes = useQuery({
    queryKey: ['teams', user.id, 'scopes'],
    queryFn: ({ signal }) => listScopes(signal),
    retry: false,
  })
  const scope = scopes.data?.scopes.find((s) => s.id === scopeId)
  const writable = !!scope?.permissions.write && scope.resourcesAvailable && !scopes.isError
  const saved = useQuery({
    queryKey: ['smart-edit-input', user.id, scopeId, job],
    queryFn: async ({ signal }) => {
      if (!job) throw new Error('作品编号无效')
      const input = await getImageToolInput(scopeId, job, signal)
      if (!input.references[0] || !isRegionEditPrompt(input.task.userPrompt ?? input.task.prompt))
        throw new Error('此作品没有智能编辑记录')
      imageToolReuseSettings(input)
      return input
    },
    enabled: !!job && !source && !!scope,
    retry: false,
  })
  const image =
    source?.kind === 'image' ? source.asset : !source ? saved.data?.references[0] : undefined
  const remember = useCallback(
    (id: string) => {
      if (id === job) return
      if (image) setSource({ kind: 'image', asset: image })
      void navigate({
        to: '/ai-tools',
        search: { scopeId, category, mixed: mixed || undefined, tool: 'studio', job: id },
        replace: true,
        ignoreBlocker: true,
      })
    },
    [job, image, scopeId, category, mixed, navigate],
  )
  function replace() {
    setSource(undefined)
    if (job)
      void navigate({
        to: '/ai-tools',
        search: { scopeId, category, mixed: mixed || undefined, tool: 'studio' },
        replace: true,
        ignoreBlocker: true,
      })
  }
  const common = { scopeId, writable, userId: user.id, onBusy: setBusy }
  const title = mixed ? '智能编辑' : '图片编辑'
  return (
    <PlatformLayout user={user} scopeId={scopeId} scopeDisabled={busy} contained workspace>
      {image ? (
        <ImageRegionEditor
          {...common}
          initial={image}
          restored={saved.data}
          onAccepted={remember}
          title={title}
          onReplace={replace}
        />
      ) : source?.kind === 'video' ? (
        <VideoGeneratorWorkspace
          user={user}
          scopeId={scopeId}
          writable={writable}
          workflow="edit"
          initialVideo={source.asset}
          onBusyChange={setBusy}
        />
      ) : job ? (
        <div className="grid justify-items-start gap-3 p-5">
          <CatalogBackLink scopeId={scopeId} fallback="图片" />
          {saved.isError || scopes.isError || (scopes.isSuccess && !scope) ? (
            <>
              <FormError>{saved.error?.message ?? scopes.error?.message ?? '空间不可用'}</FormError>
              <Button
                variant="secondary"
                onClick={() => void (scope ? saved.refetch() : scopes.refetch())}
              >
                重新读取
              </Button>
            </>
          ) : (
            <p role="status">正在读取作品…</p>
          )}
        </div>
      ) : (
        <>
          <div aria-hidden inert className="overflow-hidden px-4 pt-10 md:px-8">
            <ToolCatalog category={category} scopeId={scopeId} />
          </div>
          <SmartEditEntry
            {...common}
            title={title}
            mixed={mixed}
            onPick={setSource}
            error={
              scopes.error?.message ?? (scopes.isSuccess && !writable ? '当前空间无法编辑素材' : '')
            }
            onRetryScope={scopes.isError ? () => void scopes.refetch() : undefined}
            onClose={() =>
              void navigate({ to: '/ai-tools', search: { scopeId, category }, replace: true })
            }
          />
        </>
      )}
    </PlatformLayout>
  )
}
