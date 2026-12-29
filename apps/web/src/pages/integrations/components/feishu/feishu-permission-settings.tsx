import { integrationsMessages } from '@/i18n/messages/integrations'
import { useEffect, useState } from 'react'
import type { components } from '@opengencanvas/contracts'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { FeishuPermissionPicker } from '@/pages/integrations/components/feishu/feishu-permission-picker'
import type { useFeishuPermissions } from '@/pages/integrations/hooks/use-feishu-permissions'

export function FeishuPermissionSettings({
  state,
  preferences,
  disabled,
  onSave,
}: {
  state: components['schemas']['FeishuConnection']
  preferences: ReturnType<typeof useFeishuPermissions>
  disabled: boolean
  onSave: () => void
}) {
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => setCopied(false), [state.version])
  return (
    <>
      {preferences.catalog.isFetching && (
        <span role="status" className="text-soft">
          {integrationsMessages.loadingPermissions}
        </span>
      )}
      {preferences.catalog.isError && (
        <Button variant="secondary" onClick={() => void preferences.catalog.refetch()}>
          {integrationsMessages.reloadPermissions}
        </Button>
      )}
      {preferences.catalog.isSuccess && (
        <FeishuPermissionPicker
          catalog={preferences.catalog.data}
          selected={preferences.selected}
          granted={state.grantedUserScopes ?? []}
          disabled={disabled}
          dirty={preferences.dirty}
          busy={preferences.busy}
          onChange={preferences.change}
          onReset={preferences.reset}
          onSave={onSave}
        />
      )}
      {state.hasApplication && (
        <div className="flex justify-end">
          <Tooltip content={integrationsMessages.permissionCopyHelp}>
            <Button
              variant="ghost"
              disabled={disabled || preferences.dirty}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    JSON.stringify(
                      {
                        scopes: {
                          user: state.selectedUserScopes,
                          tenant: state.selectedTenantScopes,
                        },
                      },
                      null,
                      2,
                    ),
                  )
                  setCopied(true)
                  setError('')
                } catch {
                  setError(integrationsMessages.permissionCopyFailed)
                }
              }}
            >
              {copied ? integrationsMessages.copied : integrationsMessages.copyPermissionSetup}
            </Button>
          </Tooltip>
        </div>
      )}
      <FormError>
        {error ||
          preferences.error ||
          (preferences.catalog.isError ? integrationsMessages.readPermissionCatalogFailed : '')}
      </FormError>
    </>
  )
}
