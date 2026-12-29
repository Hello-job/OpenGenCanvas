import { integrationsMessages } from '@/i18n/messages/integrations'
import { useEffect, useState } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { AuthLayout } from '@/layouts/auth-layout'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { FeishuPanel } from '@/pages/integrations/components/feishu/feishu-panel'

export function IntegrationsPage({
  userId,
  outcome,
  requestId,
}: {
  userId: string
  outcome?: 'connected' | 'failed'
  requestId?: string
}) {
  const [busy, setBusy] = useState(false)
  useBlocker({
    shouldBlockFn: () => busy,
    enableBeforeUnload: busy,
  })
  useEffect(() => {
    if (!outcome) return
    const message = { type: 'opengencanvas:feishu-complete', result: outcome, requestId }
    // A provider's COOP policy can sever window.opener. This same-origin channel
    // carries only a correlated completion notice; the parent reloads server status.
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel('opengencanvas:feishu')
      channel.postMessage(message)
      channel.close()
    }
    window.opener?.postMessage(message, window.location.origin)
    if (window.opener) window.close()
    window.history.replaceState(window.history.state, '', '/integrations')
  }, [outcome, requestId])
  return (
    <AuthLayout title={integrationsMessages.title}>
      {outcome === 'failed' && (
        <FormError>{integrationsMessages.authorizationIncomplete}</FormError>
      )}
      <FeishuPanel key={userId} userId={userId} onBusyChange={setBusy} />
    </AuthLayout>
  )
}
