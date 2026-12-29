import { connectionsMessages } from '@/i18n/messages/connections'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useState } from 'react'
import { Folder, MessageCircle, Pencil, Play, Plug } from 'lucide-react'
import { BrandLogo } from '@opengencanvas/ui/components/brand-logo'
import { ThemeSwitcher } from '@opengencanvas/ui/components/theme-switcher'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { decideConnectionConsent } from '@/pages/connections/services/connectors'
import { useConnectionConsent } from '@/pages/connections/hooks/use-agent-connections'

export function ConnectionConsentPage({ requestId }: { requestId: string }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const { consent } = useConnectionConsent(requestId)
  const failure =
    error ||
    consent.error?.message ||
    (!requestId ? connectionsMessages.invalidAuthorizationLink : '')
  async function decide(approve: boolean) {
    if (busy || !consent.isSuccess) return
    setBusy(true)
    setError('')
    try {
      const result = await decideConnectionConsent(requestId, approve)
      window.location.assign(result.redirectUrl)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : connectionsMessages.authorizationFailed)
      setBusy(false)
    }
  }
  return (
    <main className="grid min-h-dvh place-items-center bg-shell px-4 py-16 text-sm text-foreground">
      <div className="absolute top-4 right-4">
        <ThemeSwitcher compact />
      </div>
      <section
        aria-labelledby="consent-title"
        className="w-full max-w-[520px] min-w-0 rounded-2xl border border-border-strong bg-surface p-6 sm:p-10"
      >
        <div className="flex min-w-0 items-center gap-5">
          <BrandLogo />
          <span aria-hidden="true" className="h-px min-w-3 flex-1 bg-line" />
          {consent.data && (
            <div className="flex max-w-[45%] min-w-0 items-center gap-2">
              <Plug aria-hidden="true" className="size-3.5 shrink-0 text-soft" />
              <span className="font-medium [overflow-wrap:anywhere]">
                {consent.data.clientName}
              </span>
            </div>
          )}
        </div>
        <h1 id="consent-title" className="mt-9 border-b border-line pb-5 text-sm font-semibold">
          {connectionsMessages.authorizeConnection}
        </h1>
        {consent.data && (
          <>
            <ul aria-label="请求的权限" className="mt-7 grid gap-5 leading-6">
              <li className="flex items-start gap-3">
                <Folder aria-hidden="true" className="mt-[5px] size-3.5 shrink-0 text-soft" />
                <span>读取账号内的画布</span>
              </li>
              <li className="flex items-start gap-3">
                <MessageCircle
                  aria-hidden="true"
                  className="mt-[5px] size-3.5 shrink-0 text-soft"
                />
                <span>读取本次连接创建的会话</span>
              </li>
              {consent.data.scope.includes('agent:run') && (
                <>
                  <li className="mt-2 flex items-start gap-3">
                    <Play aria-hidden="true" className="mt-[5px] size-3.5 shrink-0 text-soft" />
                    <span>运行 Agent 和生成媒体（消耗额度）</span>
                  </li>
                  <li className="flex items-start gap-3">
                    <Pencil aria-hidden="true" className="mt-[5px] size-3.5 shrink-0 text-soft" />
                    <span>修改并保存账号内的画布</span>
                  </li>
                </>
              )}
            </ul>
            <dl className="mt-9 grid gap-1.5 leading-6">
              <dt className="text-soft">回调地址</dt>
              <dd className="[overflow-wrap:anywhere]">{consent.data.redirectUri}</dd>
            </dl>
          </>
        )}
        {requestId && consent.isPending && (
          <div role="status" aria-label="加载授权信息" className="grid min-h-40 place-items-center">
            <Spinner aria-hidden="true" className="text-soft" />
          </div>
        )}
        {failure && <Alert className="mt-6 [overflow-wrap:anywhere] text-error">{failure}</Alert>}
        <div className="mt-6 grid grid-cols-2 gap-3 border-t border-line pt-7">
          <Button
            variant="outline"
            disabled={busy || !consent.isSuccess}
            onClick={() => void decide(false)}
          >
            拒绝
          </Button>
          <PrimaryButton
            type="button"
            disabled={busy || !consent.isSuccess}
            onClick={() => void decide(true)}
          >
            {busy ? connectionsMessages.processing : connectionsMessages.authorizeConnection}
          </PrimaryButton>
        </div>
      </section>
    </main>
  )
}
