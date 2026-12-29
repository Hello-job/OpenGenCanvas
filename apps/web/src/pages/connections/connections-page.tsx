import { connectionsMessages } from '@/i18n/messages/connections'
import { useState } from 'react'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { usePanelNavigationGuard } from '@opengencanvas/ui/hooks/use-panel-navigation-guard'
import { Link } from '@tanstack/react-router'
import { Copy, Plug, Unplug } from 'lucide-react'
import { AuthLayout } from '@/layouts/auth-layout'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useAgentConnections } from '@/pages/connections/hooks/use-agent-connections'

export function ConnectionsPage({ embedded = false }: { embedded?: boolean }) {
  const confirmAction = useAppConfirmation()
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [busy, setBusy] = useState(false)
  const { query, revoke: revokeMutation, allowAccount } = useAgentConnections()
  async function authorizeAccount(id: string) {
    if (busy || !query.isSuccess) return
    setBusy(true)
    setError('')
    try {
      await allowAccount.mutateAsync(id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : connectionsMessages.authorizationFailed)
    } finally {
      setBusy(false)
    }
  }
  async function revoke(id: string, clientName: string) {
    if (
      busy ||
      !query.isSuccess ||
      !(await confirmAction({
        title: `断开「${clientName}」？`,
        confirmLabel: connectionsMessages.disconnect,
        destructive: true,
      }))
    )
      return
    setBusy(true)
    setError('')
    try {
      await revokeMutation.mutateAsync(id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : connectionsMessages.disconnectedFailed)
    } finally {
      setBusy(false)
    }
  }
  usePanelNavigationGuard(() => !busy, busy)
  const content = (
    <>
      <div className="mb-6 flex flex-col gap-2.5 text-sm">
        <label htmlFor="agent-mcp-url">{connectionsMessages.mcpAddress}</label>
        <div className="flex items-center gap-2">
          <Input
            id="agent-mcp-url"
            className="min-w-0 flex-1"
            readOnly
            value={query.data?.mcpUrl ?? ''}
          />
          <IconButton
            aria-label={connectionsMessages.copyMcpAddress}
            disabled={!query.isSuccess}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(query.data!.mcpUrl)
                setCopied(true)
                setError('')
              } catch {
                setError(connectionsMessages.copyFailed)
              }
            }}
          >
            <Copy />
          </IconButton>
        </div>
      </div>
      {copied && (
        <p role="status" className="mb-3 text-soft">
          {connectionsMessages.copied}
        </p>
      )}
      <ul className="divide-y divide-line text-sm">
        {query.data?.connections.map((connection) => (
          <li key={connection.id} className="flex items-center gap-3 py-3">
            <Plug className="size-3.5 shrink-0 text-soft" />
            <span className="min-w-0 flex-1 break-words">{connection.clientName}</span>
            {connection.accountAccess ? (
              <span className="text-soft">{connectionsMessages.account}</span>
            ) : (
              <Button
                variant="secondary"
                size="sm"
                disabled={busy || !query.isSuccess}
                aria-label={`授权 ${connection.clientName} 访问账号画布`}
                onClick={() => void authorizeAccount(connection.id)}
              >
                {connectionsMessages.allowAccount}
              </Button>
            )}
            <IconButton
              aria-label={`断开 ${connection.clientName}`}
              disabled={busy || !query.isSuccess}
              onClick={() => void revoke(connection.id, connection.clientName)}
            >
              <Unplug />
            </IconButton>
          </li>
        ))}
      </ul>
      {query.isSuccess && query.data.connections.length === 0 && (
        <div className="grid h-24 place-items-center">
          <Plug className="size-3.5 text-soft" aria-hidden="true" />
        </div>
      )}
      <FormError>{error || query.error?.message}</FormError>
      {!embedded && (
        <Link to="/account" className="mt-6 inline-flex min-h-8 items-center text-sm text-soft">
          {connectionsMessages.returnToAccount}
        </Link>
      )}
    </>
  )
  return embedded ? (
    content
  ) : (
    <AuthLayout title={connectionsMessages.pageTitle}>{content}</AuthLayout>
  )
}
