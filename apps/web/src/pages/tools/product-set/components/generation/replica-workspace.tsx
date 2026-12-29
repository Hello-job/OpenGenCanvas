import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useBlocker } from '@tanstack/react-router'
import { listScopes } from '@opengencanvas/client/services/api/teams'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import type { User } from '@/lib/auth'
import { PlatformLayout } from '@/layouts/platform-layout'
import { CreationDetail } from '@/components/media/image-creations/creation-detail'
import { CatalogBackLink } from '@/pages/tools/catalog'
import { marketingToolMessages as copy } from '@/i18n/messages/marketing-tools'
import { mediaWorkspaceMessages as media } from '@/i18n/messages/media-workspace'
import { useProductSet } from '../../hooks/use-product-set'
import type { ReplicaPreset } from '../../utils/replica-presets'
import { ProductExamples } from '../examples'
import { ProductSetForm } from './product-set-form'

export function ReplicaWorkspace({
  user,
  scopeId: selected,
  preset,
}: {
  user: User
  scopeId?: string
  preset: ReplicaPreset
}) {
  const [busy, setBusy] = useState(false)
  const scopeId = selected || 'personal:' + user.id
  const scopes = useQuery({
    queryKey: ['teams', user.id, 'scopes'],
    queryFn: ({ signal }) => listScopes(signal),
    retry: false,
  })
  const scope = scopes.data?.scopes.find((item) => item.id === scopeId)
  return (
    <PlatformLayout user={user} scopeId={scopeId} scopeDisabled={busy} workspace>
      <header className="flex shrink-0 items-center justify-between px-3 py-2 md:px-5">
        <CatalogBackLink scopeId={scopeId} fallback={copy.category} />
        <Link
          className="inline-flex min-h-8 items-center rounded-lg px-2 text-soft hover:bg-nav-active"
          to="/tools/image-generator"
          search={{ scopeId }}
        >
          {copy.images}
        </Link>
      </header>
      {scopes.isPending ? (
        <div className="grid flex-1 place-items-center">
          <Spinner aria-label={media.loadingScope} />
        </div>
      ) : scopes.isError || !scope ? (
        <div className="p-5">
          <FormError>{scopes.error?.message ?? media.scopeUnavailable}</FormError>
          <Button variant="ghost" onClick={() => void scopes.refetch()}>
            {media.reload}
          </Button>
        </div>
      ) : (
        <ReplicaEditor
          scopeId={scopeId}
          userId={user.id}
          preset={preset}
          writable={scope.permissions.write && scope.resourcesAvailable}
          onBusy={setBusy}
        />
      )}
    </PlatformLayout>
  )
}

function ReplicaEditor({
  scopeId,
  userId,
  writable,
  preset,
  onBusy,
}: {
  scopeId: string
  userId: string
  writable: boolean
  preset: ReplicaPreset
  onBusy: (busy: boolean) => void
}) {
  const state = useProductSet(userId, scopeId, writable, 'hot-seller-replicate', preset)
  const [closed, setClosed] = useState<string>()
  const trigger = useRef<HTMLButtonElement>(null)
  const task = state.submission.result?.tasks[0]
  useEffect(() => onBusy(state.busy), [state.busy, onBusy])
  useBlocker({
    shouldBlockFn: () => state.busy,
    enableBeforeUnload:
      state.busy ||
      !!(state.prompt || state.references.assets.length || state.styleReference.assets.length),
  })
  return (
    <main className="mx-auto grid w-full max-w-[1500px] min-w-0 grid-cols-1 items-start gap-4 px-3 pb-6 md:px-5 lg:grid-cols-[400px_minmax(0,1fr)]">
      <section className="min-w-0 rounded-[var(--radius-composer)] bg-card">
        {!writable && (
          <span className="block px-5 pt-5 text-muted-foreground">{media.readOnly}</span>
        )}
        <ProductSetForm userId={userId} scopeId={scopeId} state={state} />
      </section>
      <section className="grid min-w-0 gap-4 rounded-[var(--radius-composer)] bg-card p-4">
        {task && (
          <Button ref={trigger} variant="secondary" onClick={() => setClosed(undefined)}>
            {copy.result}
          </Button>
        )}
        <ProductExamples tool="hot-seller-replicate" />
      </section>
      {task && closed !== task.id && (
        <CreationDetail
          key={task.id}
          task={task}
          userId={userId}
          scopeId={scopeId}
          writable={writable}
          reuseDisabled={state.disabled || state.busy}
          model={state.models.find((item) => item.id === task.modelId)}
          onClose={() => setClosed(task.id)}
          onReturnFocus={() => trigger.current?.focus()}
          onUsePrompt={state.adoptPrompt}
          onReference={(asset) => state.styleReference.replace([asset])}
          onReuse={state.reuse}
        />
      )}
    </main>
  )
}
