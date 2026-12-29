import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { listScopes } from '@opengencanvas/client/services/api/teams'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { ErrorToast } from '@opengencanvas/ui/components/ui/toast-provider'
import { createCanvas } from '@/pages/canvas/services/canvases'
import { projectMessages } from '@/i18n/messages/projects'

export function SidebarNewCanvas({
  userId,
  scopeId,
  disabled,
}: {
  userId: string
  scopeId: string
  disabled: boolean
}) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const scopes = useQuery({
    queryKey: ['teams', userId, 'scopes'],
    queryFn: ({ signal }) => listScopes(signal),
    retry: false,
  })
  const scope = scopes.data?.scopes.find((s) => s.id === scopeId)
  const locked = useRef(false)
  const request = useRef<ReturnType<typeof crypto.randomUUID> | undefined>(undefined)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState('')
  const available = !!scope?.permissions.write && scope.resourcesAvailable && !scopes.isError
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  async function create() {
    if (locked.current || disabled || !available) return
    locked.current = true
    setCreating(true)
    setError('')
    try {
      request.current ??= crypto.randomUUID()
      const canvas = await createCanvas(request.current, projectMessages.untitled, scopeId)
      request.current = undefined
      void client.invalidateQueries({ queryKey: ['canvases', userId, scopeId] })
      if (mounted.current)
        await navigate({ to: '/canvas/$canvasId', params: { canvasId: canvas.id } })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : projectMessages.createFailed)
    } finally {
      locked.current = false
      setCreating(false)
    }
  }
  return (
    <>
      <Tooltip content={projectMessages.blankProject} side="right">
        <IconButton
          aria-label={projectMessages.blankProject}
          disabled={creating || disabled || !available}
          className="sidebar-icon-trigger mx-auto size-9"
          onClick={() => void create()}
        >
          {creating ? (
            <Spinner aria-hidden />
          ) : (
            <Plus className="size-3.5" data-sidebar-icon="plus" aria-hidden />
          )}
        </IconButton>
      </Tooltip>
      <ErrorToast message={error || undefined} />
    </>
  )
}
