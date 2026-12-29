import { integrationsMessages } from '@/i18n/messages/integrations'
import { useRef, useState, useEffect, useId } from 'react'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, FileText, Unplug } from 'lucide-react'
import { Button, ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useFeishuSetup } from '@/pages/integrations/hooks/use-feishu-setup'
import { useFeishuConnection } from '@/pages/integrations/hooks/use-feishu-connection'
import { importFeishuDocument } from '@/pages/integrations/services/integrations'
import type { AgentFile } from '@opengencanvas/client/types/agent'
import { useFeishuPermissions } from '@/pages/integrations/hooks/use-feishu-permissions'
import { FeishuPermissionSettings } from '@/pages/integrations/components/feishu/feishu-permission-settings'
import { BrandLogo } from '@opengencanvas/ui/components/brand-logo'
import { FeishuIcon } from '@/components/icons/feishu-icon'

export function FeishuPanel({
  userId,
  onImported,
  onBusyChange,
}: {
  userId: string
  onImported?: (file: AgentFile) => void
  onBusyChange?: (busy: boolean) => void
}) {
  const confirmAction = useAppConfirmation()
  const [advanced, setAdvanced] = useState(false)
  const connection = useFeishuConnection(userId)
  const setup = useFeishuSetup(userId, connection.query.data?.setup)
  const preferences = useFeishuPermissions(
    userId,
    connection.query.isSuccess ? connection.query.data : undefined,
    advanced,
  )
  const client = useQueryClient()
  const id = useId()
  const settingsId = useId()
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const attempt = useRef<{ requestId: string; url: string } | null>(null)
  const operation = useRef<AbortController | null>(null)
  const owner = useRef(userId)
  const callbacks = useRef({ onImported, onBusyChange })
  useEffect(() => {
    callbacks.current = { onImported, onBusyChange }
  }, [onImported, onBusyChange])
  useEffect(() => {
    owner.current = userId
    return () => {
      owner.current = ''
      operation.current?.abort()
      callbacks.current.onBusyChange?.(false)
    }
  }, [userId])

  async function read() {
    if (
      operation.current ||
      preferences.dirty ||
      !connection.query.isSuccess ||
      connection.query.data.state !== 'connected'
    )
      return
    const input = url.trim()
    if (attempt.current?.url !== input)
      attempt.current = { requestId: crypto.randomUUID(), url: input }
    const controller = new AbortController()
    operation.current = controller
    setBusy(true)
    setError('')
    try {
      const file = await importFeishuDocument(attempt.current, controller.signal)
      if (owner.current !== userId || controller.signal.aborted) return
      client.setQueryData(['agent-file', userId, file.id], file)
      callbacks.current.onImported?.(file)
    } catch (cause) {
      if (owner.current !== userId || controller.signal.aborted) return
      setError(cause instanceof Error ? cause.message : integrationsMessages.readFailed)
      void connection.query.refetch()
    } finally {
      operation.current = null
      if (owner.current === userId) {
        setBusy(false)
      }
    }
  }
  const state = connection.query.data
  const preferencesReady =
    Array.isArray(state?.selectedUserScopes) &&
    Array.isArray(state?.selectedTenantScopes) &&
    Number.isSafeInteger(state?.version)
  const connected = state?.state === 'connected' && !setup.active
  const needsAuthorization = state?.state === 'connected' && (state.missingScopes?.length ?? 0) > 0
  const step = setup.active
    ? setup.flow!.step
    : state?.hasApplication
      ? 'authorization'
      : 'application'
  const locked = busy || connection.busy || setup.busy || preferences.busy
  const canRead = state?.capabilities?.some(
    (capability) => capability === 'read_docx_link' || capability === 'read_wiki_docx_link',
  )
  const preventClose = locked || preferences.dirty
  useEffect(() => {
    callbacks.current.onBusyChange?.(preventClose)
  }, [preventClose])
  return (
    <div className="flex min-w-0 flex-col gap-5 text-sm">
      <div className="flex flex-col items-center gap-5 pt-2 pb-1 text-center">
        <div aria-hidden="true" className="flex items-center gap-3">
          <span className="flex size-12 items-center justify-center rounded-xl border border-line bg-contrast/5">
            <BrandLogo compact />
          </span>
          <span className="flex items-center gap-1 text-soft">
            <span className="size-1 rounded-full bg-current" />
            <span className="size-1 rounded-full bg-current" />
            <span className="size-1 rounded-full bg-current" />
          </span>
          <FeishuIcon className="size-12 rounded-xl" />
        </div>
        <h2 className="font-semibold text-foreground">
          {setup.active ? (
            <span role="status">
              {step === 'application'
                ? integrationsMessages.createApplicationStep
                : integrationsMessages.authorizeFeishuStep}
            </span>
          ) : state?.available && !connected ? (
            state.hasApplication ? (
              integrationsMessages.authorizeFeishu
            ) : (
              integrationsMessages.connectFeishu
            )
          ) : (
            integrationsMessages.feishu
          )}
        </h2>
      </div>
      {connection.query.isPending && (
        <span role="status" className="text-center text-soft">
          {integrationsMessages.loadingConnection}
        </span>
      )}
      {connection.query.isError && (
        <Button variant="secondary" onClick={() => void connection.query.refetch()}>
          {integrationsMessages.reload}
        </Button>
      )}
      {state && !state.available && (
        <FormError>{integrationsMessages.encryptionUnavailable}</FormError>
      )}
      {state?.available && (
        <>
          <dl className="mx-auto grid max-w-full grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 empty:hidden">
            {state.displayName && (
              <>
                <dt className="text-soft">{integrationsMessages.account}</dt>
                <dd className="min-w-0 truncate">{state.displayName}</dd>
              </>
            )}
            {!setup.active && (
              <>
                <dt className="text-soft">{integrationsMessages.status}</dt>
                <dd>
                  {
                    {
                      connected: needsAuthorization
                        ? integrationsMessages.additionalAuthorizationRequired
                        : integrationsMessages.connected,
                      disconnected: integrationsMessages.disconnected,
                      refreshing: integrationsMessages.refreshingAuthorization,
                      reauth_required: state.hasApplication
                        ? integrationsMessages.needsAuthorization
                        : integrationsMessages.needsReconnect,
                      application_ready: integrationsMessages.applicationReady,
                    }[state.state]
                  }
                </dd>
              </>
            )}
          </dl>
          {connected && canRead && onImported && (
            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault()
                void read()
              }}
            >
              <label htmlFor={id}>{integrationsMessages.documentLink}</label>
              <Input
                id={id}
                type="url"
                required
                maxLength={2048}
                value={url}
                disabled={locked || preferences.dirty}
                autoComplete="off"
                onChange={(event) => setUrl(event.target.value)}
              />
              <Button
                type="submit"
                disabled={locked || preferences.dirty || !url.trim()}
                className="gap-2"
              >
                <FileText className="size-3.5" />
                {busy ? integrationsMessages.reading : integrationsMessages.addToMessage}
              </Button>
            </form>
          )}
          <div className="flex flex-wrap justify-center gap-2 empty:hidden">
            {setup.active && (
              <Button variant="ghost" disabled={locked} onClick={() => void setup.cancel()}>
                {integrationsMessages.cancelConnection}
              </Button>
            )}
            {(!connected || needsAuthorization || advanced) &&
              (!state.hasApplication || preferences.selected.user.length > 0) && (
                <Button
                  variant={connected ? 'secondary' : 'primary'}
                  disabled={
                    locked ||
                    preferences.dirty ||
                    (preferences.selected.user.length === 0 &&
                      preferences.selected.tenant.length === 0) ||
                    !connection.query.isSuccess
                  }
                  onClick={() => void setup.connect(step)}
                  className="gap-2 font-medium"
                >
                  {setup.busy
                    ? integrationsMessages.preparingConnection
                    : connected
                      ? needsAuthorization
                        ? integrationsMessages.additionalAuthorization
                        : integrationsMessages.reauthorize
                      : setup.active
                        ? step === 'application'
                          ? integrationsMessages.openApplicationWindow
                          : integrationsMessages.openAuthorizationWindow
                        : state.hasApplication
                          ? integrationsMessages.goToAuthorization
                          : integrationsMessages.connectFeishu}
                  <ArrowUpRight className="size-3.5" />
                </Button>
              )}
          </div>
          <div className="flex flex-wrap justify-center gap-1">
            {state.applicationUrl && (
              <ButtonLink
                href={state.applicationUrl}
                target="_blank"
                rel="noopener noreferrer"
                variant="ghost"
                size="sm"
              >
                {integrationsMessages.goToConfiguration}
                <ArrowUpRight className="size-3.5" />
              </ButtonLink>
            )}
            {!setup.active && (state.state !== 'disconnected' || state.hasApplication) && (
              <Button
                variant="ghost"
                size="sm"
                disabled={locked || preferences.dirty || !connection.query.isSuccess}
                onClick={async () => {
                  if (
                    await confirmAction({
                      title: integrationsMessages.confirmDisconnect,
                      confirmLabel: integrationsMessages.disconnect,
                      destructive: true,
                    })
                  )
                    await connection.disconnect()
                }}
                className="gap-2"
              >
                <Unplug className="size-3.5" />
                {integrationsMessages.disconnect}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={advanced}
              aria-controls={settingsId}
              disabled={locked || setup.active || preferences.dirty || !connection.query.isSuccess}
              onClick={() => setAdvanced((current) => !current)}
            >
              {integrationsMessages.advancedSettings}
            </Button>
          </div>
          <div id={settingsId} hidden={!advanced} className="flex min-w-0 flex-col gap-4">
            {advanced && (
              <FeishuPermissionSettings
                state={state}
                preferences={preferences}
                disabled={
                  locked || setup.active || !connection.query.isSuccess || !preferencesReady
                }
                onSave={() => void preferences.save()}
              />
            )}
          </div>
        </>
      )}
      <FormError>
        {error ||
          setup.error ||
          connection.error ||
          (connection.query.isError ? integrationsMessages.readConnectionFailed : '')}
      </FormError>
    </div>
  )
}
