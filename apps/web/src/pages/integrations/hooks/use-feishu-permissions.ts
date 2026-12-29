import { integrationsMessages } from '@/i18n/messages/integrations'
import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { components } from '@opengencanvas/contracts'
import {
  getFeishuPermissionCatalog,
  saveFeishuPermissions,
} from '@/pages/integrations/services/integrations'

type Status = components['schemas']['FeishuConnection']
export type PermissionIdentity = 'user' | 'tenant'
export type PermissionChoice = Record<PermissionIdentity, string[]>
type Draft = {
  userId: string
  version: number
  catalogVersion: string
  base: PermissionChoice
  selected: PermissionChoice
}

function sameScopes(left: string[], right: string[]) {
  const values = new Set(right)
  return left.length === right.length && left.every((value) => values.has(value))
}
function same(left: PermissionChoice, right: PermissionChoice) {
  return sameScopes(left.user, right.user) && sameScopes(left.tenant, right.tenant)
}
function draftFrom(userId: string, status: Status): Draft {
  const selected = { user: status.selectedUserScopes, tenant: status.selectedTenantScopes }
  return {
    userId,
    version: status.version,
    catalogVersion: status.catalogVersion,
    base: selected,
    selected,
  }
}

export function useFeishuPermissions(userId: string, status?: Status, enabled = true) {
  const client = useQueryClient()
  const catalog = useQuery({
    queryKey: ['feishu-permission-catalog', status?.catalogVersion],
    queryFn: ({ signal }) => getFeishuPermissionCatalog(signal),
    enabled: enabled && !!status?.catalogVersion && status.available,
    retry: false,
    staleTime: Infinity,
  })
  const [draft, setDraft] = useState<Draft | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const owner = useRef(userId)
  const operation = useRef<AbortController | null>(null)
  useEffect(() => {
    owner.current = userId
    setBusy(false)
    setError('')
    setDraft(null)
    return () => {
      owner.current = ''
      operation.current?.abort()
      operation.current = null
    }
  }, [userId])
  useEffect(() => {
    if (!status?.selectedUserScopes || !status.selectedTenantScopes) return
    const next = draftFrom(userId, status)
    setDraft((current) =>
      current?.userId === userId &&
      !same(current.base, current.selected) &&
      !same(current.selected, next.selected)
        ? current
        : next,
    )
  }, [status, userId])
  const selected =
    draft?.userId === userId
      ? draft.selected
      : {
          user: status?.selectedUserScopes ?? [],
          tenant: status?.selectedTenantScopes ?? [],
        }
  const dirty = !!draft && draft.userId === userId && !same(draft.base, draft.selected)
  const reset = () => {
    if (!status?.selectedUserScopes || !status.selectedTenantScopes) return
    setDraft(draftFrom(userId, status))
    setError('')
  }
  const change = (identity: PermissionIdentity, scopes: string[]) => {
    if (busy || !status?.selectedUserScopes || !status.selectedTenantScopes) return
    setDraft((current) => {
      const base = current?.userId === userId ? current : draftFrom(userId, status)
      return { ...base, selected: { ...base.selected, [identity]: scopes } }
    })
  }
  async function save() {
    if (
      !status ||
      !draft ||
      draft.userId !== userId ||
      !dirty ||
      operation.current ||
      !catalog.isSuccess
    )
      return
    const controller = new AbortController()
    operation.current = controller
    setBusy(true)
    setError('')
    try {
      const next = await saveFeishuPermissions(
        {
          version: draft.version,
          catalogVersion: draft.catalogVersion,
          userScopes: draft.selected.user,
          tenantScopes: draft.selected.tenant,
        },
        controller.signal,
      )
      if (owner.current !== userId || controller.signal.aborted) return
      client.setQueryData(['feishu-connection', userId], next)
      setDraft(draftFrom(userId, next))
    } catch (cause) {
      if (owner.current === userId && !controller.signal.aborted) {
        setError(
          cause instanceof Error ? cause.message : integrationsMessages.savePermissionsFailed,
        )
        // Refresh authoritative versions without retrying the write or discarding the draft.
        await client.invalidateQueries({ queryKey: ['feishu-connection', userId] })
      }
    } finally {
      if (operation.current === controller) operation.current = null
      if (owner.current === userId) setBusy(false)
    }
  }
  return { selected, dirty, busy, error, change, reset, save, catalog }
}
