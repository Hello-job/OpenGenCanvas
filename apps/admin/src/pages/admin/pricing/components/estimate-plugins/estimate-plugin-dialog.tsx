import { useRef, useState, type FormEvent } from 'react'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { CreditPriceModel } from '@opengencanvas/client/types/credits'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { estimatePlugins as t } from '@/i18n/messages/estimate-plugins'
import { imageTiers } from '@/i18n/messages/image-tiers'
import {
  EditorBody,
  EditorCancel,
  EditorDialog,
  EditorFooter,
} from '@/pages/admin/components/editor-dialog'
import { saveEstimatePlugin } from '../../services/estimate-plugin'
import { GPTImageTierFields } from './gpt-image-tier-fields'

type Plugin = NonNullable<CreditPriceModel['estimatePlugin']>
const editors = {
  'gpt-image-2.6-tiers': { title: imageTiers.title, Fields: GPTImageTierFields },
}

export function hasEstimatePluginEditor(id: string) {
  return Object.hasOwn(editors, id)
}

export function EstimatePluginDialog({
  item,
  initial,
  close,
}: {
  item: CreditPriceModel
  initial: Plugin
  close: () => void
}) {
  const [enabled, setEnabled] = useState(initial.enabled)
  const [config, setConfig] = useState(initial.config)
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const dirty =
    enabled !== initial.enabled ||
    (enabled && JSON.stringify(config) !== JSON.stringify(initial.config))
  const { title, Fields } = editors[initial.id]
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (pending.current || blocked || !dirty) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      await saveEstimatePlugin(item.model.id, {
        ...initial,
        enabled,
        config: enabled ? config : initial.config,
        templateRevision: item.model.revision,
        priceVersion: item.version,
      })
      close()
    } catch (cause) {
      const stale = cause instanceof APIError && cause.status === 409
      setBlocked(stale)
      setError(stale ? t.stale : cause instanceof Error ? cause.message : t.failed)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return (
    <EditorDialog title={title} dirty={dirty} busy={busy} close={close}>
      <form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
        <EditorBody className="grid content-start gap-4">
          <div className="grid gap-1">
            <strong className="wrap-anywhere">
              {item.model.name} · {item.connectionName}
            </strong>
            <p className="text-muted-foreground">{t.scope}</p>
          </div>
          <label className="flex items-center gap-2">
            <Checkbox
              aria-label={t.enable}
              checked={enabled}
              disabled={busy || blocked}
              onCheckedChange={(value) => setEnabled(value === true)}
            />
            {t.enable}
          </label>
          {enabled ? (
            <Fields value={config} onChange={setConfig} disabled={busy || blocked} />
          ) : (
            <p className="text-muted-foreground">{t.off}</p>
          )}
          <FormError>{error}</FormError>
        </EditorBody>
        <EditorFooter>
          <EditorCancel disabled={busy} />
          <PrimaryButton disabled={busy || blocked || !dirty}>
            {busy ? t.saving : t.save}
          </PrimaryButton>
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}
