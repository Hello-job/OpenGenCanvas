import { FormError } from '@openmera/ui/components/ui/form-error'
import { ErrorToast } from '@openmera/ui/components/ui/toast-provider'
import { useState } from 'react'
import { createCanvas, listCanvases } from '@/pages/canvas/services/canvases'
import { Link, useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import type { User } from '@/lib/auth'
import { getSystemStatus } from '@/services/api/system'
import { PlatformLayout } from '@/layouts/platform-layout'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { listScopes } from '@openmera/client/services/api/teams'
import { CanvasPreview } from '@/pages/workbench/components/canvas-preview'
import { CreationHome } from './creation-home'
import { projectMessages } from '@/i18n/messages/projects'
import type { CreationMode } from '@/lib/workbench/modes'

const updatedDate = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'Asia/Shanghai',
})

export function WorkbenchPage({
  user,
  scopeId: requestedScopeId,
  canvasHome = false,
  mode,
}: {
  user: User
  scopeId?: string
  mode?: CreationMode
  canvasHome?: boolean
}) {
  return canvasHome ? (
    <CanvasList user={user} scopeId={requestedScopeId} />
  ) : (
    <CreationHome user={user} scopeId={requestedScopeId} mode={mode} />
  )
}
function CanvasList({ user, scopeId: requestedScopeId }: { user: User; scopeId?: string }) {
  const scopeId = requestedScopeId ?? `personal:${user.id}`
  const scopes = useQuery({
    queryKey: ['teams', user.id, 'scopes'],
    queryFn: ({ signal }) => listScopes(signal),
    retry: false,
    staleTime: 0,
  })
  const currentScope = scopes.data?.scopes.find((scope) => scope.id === scopeId)
  const canCreate =
    !!currentScope?.permissions.write && currentScope.resourcesAvailable && !scopes.isError
  const scopeError =
    scopes.error?.message || (scopes.isSuccess && !currentScope ? '空间不存在或无权访问' : '')
  const navigate = useNavigate(),
    [creating, setCreating] = useState(false),
    [error, setError] = useState('')
  const canvases = useQuery({
    queryKey: ['canvases', user.id, scopeId],
    queryFn: () => listCanvases(scopeId),
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
  })
  async function create() {
    setCreating(true)
    setError('')
    try {
      const canvas = await createCanvas(crypto.randomUUID(), projectMessages.untitled, scopeId)
      await navigate({ to: '/canvas/$canvasId', params: { canvasId: canvas.id } })
    } catch (e) {
      setError(e instanceof Error ? e.message : projectMessages.createFailed)
    } finally {
      setCreating(false)
    }
  }
  const status = useQuery({
    queryKey: ['system-status'],
    queryFn: ({ signal }) => getSystemStatus(signal),
  })
  return (
    <PlatformLayout user={user} scopeId={scopeId} scopeDisabled={creating}>
      <ErrorToast message={status.isError ? '服务未连接' : undefined} />
      <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 pb-10 md:px-8">
        <nav
          aria-label="创作视图"
          className="mx-auto mt-6 flex w-fit items-center gap-1 rounded-full bg-field p-1 md:mt-10"
        >
          <Link
            to="/workbench"
            search={{ scopeId: requestedScopeId }}
            className="grid min-h-8 min-w-20 place-items-center rounded-full px-4 text-soft aria-[current=page]:bg-foreground aria-[current=page]:text-background"
          >
            生成
          </Link>
          <Link
            to="/canvas"
            search={{ scopeId: requestedScopeId }}
            aria-current="page"
            className="grid min-h-8 min-w-20 place-items-center rounded-full px-4 text-soft aria-[current=page]:bg-foreground aria-[current=page]:text-background"
          >
            {projectMessages.projects}
          </Link>
        </nav>

        <section
          aria-label={projectMessages.projects}
          className="mx-auto grid max-w-[1024px] gap-5 pt-10 pb-9 md:pt-16"
        >
          <h1 className="text-center font-semibold">{projectMessages.projects}</h1>
          <Button
            variant="ghost"
            disabled={creating || !canCreate}
            onClick={() => void create()}
            className="flex h-32 w-full flex-col gap-2 rounded-2xl border border-line bg-card hover:bg-field"
          >
            <span className="grid size-8 place-items-center rounded-lg bg-foreground text-background">
              <Plus className="size-3.5" />
            </span>
            {projectMessages.blankProject}
          </Button>
        </section>
        <div className="mb-6 flex items-center justify-between gap-4">
          <h2 id="recent-canvases" tabIndex={-1} className="scroll-mt-5 text-sm font-medium">
            {projectMessages.recentProjects}
          </h2>
        </div>
        {(error || scopeError || canvases.error) && (
          <FormError>
            <span>{error || scopeError || canvases.error?.message}</span>
            {canvases.isError && (
              <Button variant="ghost" size="sm" onClick={() => void canvases.refetch()}>
                重试
              </Button>
            )}
          </FormError>
        )}
        <div className="grid grid-cols-1 gap-x-5 gap-y-7 min-[480px]:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {canvases.data?.canvases.map((canvas) => (
            <Link
              key={canvas.id}
              to="/canvas/$canvasId"
              params={{ canvasId: canvas.id }}
              aria-label={canvas.name}
              className="group block min-w-0 rounded-[var(--radius-content)] focus-visible:outline-offset-4"
            >
              <CanvasPreview userId={user.id} canvas={canvas} />
              <div className="flex items-center gap-3 pt-3 text-sm">
                <span className="truncate font-medium">{canvas.name}</span>
              </div>
              <time
                dateTime={canvas.updatedAt}
                title={new Date(canvas.updatedAt).toLocaleString('zh-CN', {
                  timeZone: 'Asia/Shanghai',
                })}
                className="mt-1 block text-muted-foreground tabular-nums"
              >
                {updatedDate.format(new Date(canvas.updatedAt))}
              </time>
            </Link>
          ))}
        </div>
        {canvases.isPending && (
          <p role="status" className="text-sm text-muted-foreground">
            正在载入…
          </p>
        )}
      </main>
    </PlatformLayout>
  )
}
