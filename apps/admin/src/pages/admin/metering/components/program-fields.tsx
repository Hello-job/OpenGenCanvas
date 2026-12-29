import { AdminField } from '@/pages/admin/components/form-fields'
import { Input } from '@/components/ui/beui/input'
import { FormSelect } from '@/components/ui/form-select'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { meterMessages as t } from '@/i18n/messages/metering'
import { offerMessages } from '@/i18n/messages/channel-offers'
import type { Program, Capabilities } from '../utils/program'

export function ProgramFields({
  program,
  capabilities,
  change,
  currency,
  limit = '',
  setLimit,
}: {
  program: Program
  capabilities: Capabilities
  change: (p: Program) => void
  currency?: string
  limit?: string
  setLimit?: (v: string) => void
}) {
  const { request, tokens, meters } = capabilities
  const { plugin } = program
  const measured = plugin !== 'request'
  const available = plugin === 'tokens' ? tokens : plugin === 'receipt' ? meters.length > 0 : true
  const vars =
    plugin === 'tokens'
      ? ['input_tokens', 'output_tokens', 'cached_tokens', 'total_tokens']
      : plugin === 'receipt'
        ? meters.map((f) => f.key)
        : []
  const base = request.includes('duration')
    ? 'duration'
    : request.includes('characters')
      ? 'ceil(characters / 1000)'
      : 'request'
  const example =
    plugin === 'tokens'
      ? '(input_tokens * 2 + output_tokens * 8) / 1000000'
      : (plugin === 'receipt' ? meters[0]?.key : base) + ' * 0.25'
  function formula(key: 'formula' | 'estimate' | 'hold', title: string, placeholder?: string) {
    return (
      <AdminField>
        {title}
        <Input
          spellCheck={false}
          autoComplete="off"
          maxLength={512}
          className="font-mono"
          value={program[key] ?? ''}
          placeholder={placeholder}
          onChange={(event) => change({ ...program, [key]: event.target.value })}
        />
      </AdminField>
    )
  }
  return (
    <div className="grid gap-1 sm:col-span-2">
      <AdminField>
        {t.plugin}
        <FormSelect
          aria-label={t.plugin}
          value={plugin}
          onValueChange={(value) => change({ plugin: value as Program['plugin'], formula: '' })}
        >
          <option value="request">{t.request}</option>
          {(tokens || plugin === 'tokens') && (
            <option value="tokens" disabled={!tokens}>
              {t.tokens}
            </option>
          )}
          {(meters.length > 0 || plugin === 'receipt') && (
            <option value="receipt" disabled={!meters.length}>
              {t.receipt}
            </option>
          )}
        </FormSelect>
      </AdminField>
      {!available && (
        <p role="alert" className="text-sm text-warning">
          {t.unavailable}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        {t.variables}
        {[...request, ...vars].map((k) => (
          <code key={k} className="rounded bg-muted px-1">
            {k}
          </code>
        ))}
        {!program.formula && available && (
          <Button
            type="button"
            variant="secondary"
            onClick={() => change({ ...program, formula: example })}
          >
            {t.example}
          </Button>
        )}
      </div>
      {formula(
        'formula',
        t.formula + ' · ' + (currency ?? offerMessages.credits),
        available ? example : undefined,
      )}
      <p className="mb-3 text-xs leading-5 text-muted-foreground">
        {currency ? t.costHint : t.saleHint}
        {t.operators}
      </p>
      {measured && setLimit && (
        <>
          <div className="grid gap-x-3 sm:grid-cols-2">
            {formula('estimate', t.estimate)}
            {formula('hold', t.hold)}
          </div>
          <AdminField>
            {t.limit}
            <Input
              inputMode="decimal"
              value={limit}
              onChange={(event) => setLimit(event.target.value)}
            />
          </AdminField>
          <p className="mb-3 text-xs leading-5 text-muted-foreground">{t.safety}</p>
        </>
      )}
    </div>
  )
}
