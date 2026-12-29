import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useState } from 'react'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { StageIcon } from '@opengencanvas/ui/components/icons/product-icons'
import { Plus, Trash2 } from 'lucide-react'
import { PlatformLayout } from '@/layouts/platform-layout'
import type { User } from '@/lib/auth'
import { createStudio, deleteStudio, listStudios } from '@/pages/studio/services/studios'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import type { StudioSummary } from '@/types/studio'

export function StudioPage({ user }: { user: User }) {
  const confirmAction = useAppConfirmation()
  const navigate = useNavigate(),
    client = useQueryClient()
  const projects = useQuery({ queryKey: ['studios', user.id], queryFn: listStudios })
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function create() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const project = await createStudio(crypto.randomUUID())
      await navigate({ to: '/studio/$projectId', params: { projectId: project.id } })
    } catch (e) {
      setError(e instanceof Error ? e.message : '创建失败')
    } finally {
      setBusy(false)
    }
  }
  async function remove(project: StudioSummary) {
    if (
      busy ||
      !(await confirmAction({
        title: `删除「${project.name}」？`,
        confirmLabel: '删除项目',
        destructive: true,
      }))
    )
      return
    setBusy(true)
    setError('')
    try {
      await deleteStudio(project.id, project.revision)
      await client.invalidateQueries({ queryKey: ['studios', user.id] })
    } catch (e) {
      setError(e instanceof Error ? e.message : '删除失败')
    } finally {
      setBusy(false)
    }
  }
  return (
    <PlatformLayout user={user}>
      <main className="mx-auto w-full max-w-[1600px] px-4 py-8 md:px-8">
        <div className="mb-6 flex items-center justify-between">
          <h1 className="text-sm font-medium">3D-BOX</h1>
          <Button
            disabled={busy}
            className="gap-2 bg-primary text-primary-foreground"
            onClick={() => {
              void create()
            }}
          >
            <Plus className="size-3.5" />
            新建项目
          </Button>
        </div>
        {(error || projects.error) && <FormError>{error || projects.error?.message}</FormError>}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {projects.data?.projects.map((project) => (
            <article
              key={project.id}
              className="group relative overflow-hidden rounded-2xl bg-card hover:bg-field"
            >
              <Link
                to="/studio/$projectId"
                params={{ projectId: project.id }}
                className="block focus-visible:outline-1 focus-visible:outline-contrast/40"
              >
                <div className="grid aspect-video place-items-center bg-field">
                  <StageIcon className="size-12 text-contrast/25 light:text-muted-foreground" />
                </div>
                <div className="flex items-center justify-between gap-3 p-4">
                  <span className="truncate">{project.name}</span>
                  <time className="shrink-0 text-contrast/55 tabular-nums light:text-muted-foreground">
                    {new Date(project.updatedAt).toLocaleDateString()}
                  </time>
                </div>
              </Link>
              <IconButton
                className="absolute top-2 right-2 bg-field/80 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100"
                aria-label={`删除 ${project.name}`}
                disabled={busy}
                onClick={() => void remove(project)}
              >
                <Trash2 />
              </IconButton>
            </article>
          ))}
          {!projects.isPending && !projects.error && !projects.data?.projects.length && (
            <Button
              aria-label="新建 3D-BOX"
              className="grid aspect-video place-items-center rounded-xl border border-dashed border-border bg-transparent"
              disabled={busy}
              onClick={() => {
                void create()
              }}
            >
              <StageIcon className="size-12 text-contrast/30 light:text-muted-foreground" />
            </Button>
          )}
        </div>
      </main>
    </PlatformLayout>
  )
}
