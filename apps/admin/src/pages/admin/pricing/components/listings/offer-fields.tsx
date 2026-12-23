import { ProgramFields } from '@/pages/admin/metering/components/program-fields'
import { freshProgram } from '@/pages/admin/metering/utils/program'
import { meterMessages as t } from '@/i18n/messages/metering'
import { AdminField, AdminFieldGroup } from '@/pages/admin/components/form-fields'
import { Input } from '@/components/ui/beui/input'
import { FormSelect } from '@/components/ui/form-select'
import { offerMessages as m } from '@/i18n/messages/channel-offers'
import { selectedRates, type OfferDraft, type offerOptions } from '../../utils/listing-rules'

export function OfferFields({
  draft,
  options,
  change,
}: {
  draft: OfferDraft
  options: ReturnType<typeof offerOptions>
  change: (next: OfferDraft) => void
}) {
  const { chat, units, capabilities, axes } = options
  const axis = axes.find((a) => a.key === draft.axis)
  const { mode, unit } = selectedRates(draft, units)
  const patch = (fields: Partial<OfferDraft>) => change({ ...draft, mode, ...fields })
  function rates(token: boolean) {
    const label = m.credits
    function field(key: keyof OfferDraft['sale'], title: string) {
      return (
        <AdminField>
          {title} · {label}
          <Input
            inputMode="decimal"
            autoComplete="off"
            value={draft.sale[key]}
            onChange={(e) => patch({ sale: { ...draft.sale, [key]: e.target.value } })}
          />
        </AdminField>
      )
    }
    return token ? (
      <div className="grid gap-x-3 sm:grid-cols-2">
        {field('input', m.input)}
        {field('output', m.output)}
        {field('cachedInput', m.cache)}
        {!chat && (
          <AdminField>
            {m.reserve}
            <Input
              inputMode="decimal"
              value={draft.reserve}
              onChange={(e) => patch({ reserve: e.target.value })}
            />
          </AdminField>
        )}
      </div>
    ) : (
      field('rate', m.amount)
    )
  }
  const choices = [...units, 'expression' as const].map((value) => (
    <option key={value} value={value}>
      {m.units[value]}
    </option>
  ))
  return (
    <div className="mt-2 border-t border-admin-line pt-5">
      <AdminFieldGroup title={m.sale}>
        <div
          className={
            unit === 'token' || unit === 'expression' || mode === 'free'
              ? ''
              : 'grid gap-x-3 sm:grid-cols-2'
          }
        >
          <AdminField>
            {m.meter}
            <FormSelect
              value={mode}
              aria-label={m.meter}
              onValueChange={(value) => patch({ mode: value as OfferDraft['mode'] })}
            >
              {choices}
              <option value="free">{m.units.free}</option>
            </FormSelect>
          </AdminField>
          {mode !== 'free' && unit !== 'expression' && rates(unit === 'token')}
          {unit === 'expression' && (
            <>
              {axes.length > 0 && (
                <AdminField>
                  {t.brackets}
                  <FormSelect
                    aria-label={t.brackets}
                    value={draft.axis || '__all'}
                    onValueChange={(value) =>
                      patch({ axis: value === '__all' ? undefined : value, tiers: {} })
                    }
                  >
                    <option value="__all">{t.shared}</option>
                    {axes
                      .filter((a) => a.key && a.values.length > 0)
                      .map((a) => (
                        <option key={a.key} value={a.key}>
                          {a.label || a.key}
                        </option>
                      ))}
                  </FormSelect>
                </AdminField>
              )}
              {axis ? (
                <>
                  {axis.values.map((value) => {
                    const key = JSON.stringify(value)
                    return (
                      <div key={key} className="mb-3 border-t border-admin-line pt-3">
                        <h4 className="mb-2 font-medium">
                          {axis.label} · {String(value)}
                        </h4>
                        <ProgramFields
                          capabilities={capabilities}
                          program={draft.tiers?.[key] ?? freshProgram()}
                          change={(p) => patch({ tiers: { ...draft.tiers, [key]: p } })}
                        />
                      </div>
                    )
                  })}
                  {axis.values.some((v) => {
                    const p = draft.tiers?.[JSON.stringify(v)]
                    return p && p.plugin !== 'request'
                  }) && (
                    <AdminField>
                      {t.limit}
                      <Input
                        value={draft.reserve}
                        onChange={(e) => patch({ reserve: e.target.value })}
                      />
                    </AdminField>
                  )}
                </>
              ) : (
                <ProgramFields
                  capabilities={capabilities}
                  program={draft.program}
                  change={(program) => patch({ program })}
                  limit={draft.reserve}
                  setLimit={(reserve) => patch({ reserve })}
                />
              )}
            </>
          )}
        </div>
        <div className="mb-4 grid gap-1 text-xs leading-5 text-muted-foreground">
          {mode === 'free' && <p>{m.noCharge}</p>}
          {(unit !== 'expression' || chat) && <p>{chat ? m.chat : m.media}</p>}
          {unit === 'token' && <p>{m.tokenHint}</p>}
          {chat && !units.includes('token') && <p>{m.usage}</p>}
        </div>
      </AdminFieldGroup>
    </div>
  )
}
