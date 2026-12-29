import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { AdminField } from '@/pages/admin/components/form-fields'
import { Input } from '@/components/ui/beui/input'
import { meterMessages as t } from '@/i18n/messages/metering'
import type { Meter } from '@/pages/admin/metering/utils/program'

export function UsageFields({ fields, change }: { fields: Meter[]; change: (v: Meter[]) => void }) {
  return (
    <div className="mb-3 grid gap-2 sm:col-span-2">
      {fields.length > 0 && <p className="text-xs leading-5 text-muted-foreground">{t.mapping}</p>}
      {fields.map((f, i) => (
        <div className="grid items-center gap-x-2 sm:grid-cols-[1fr_1fr_0.65fr_auto]" key={i}>
          {(['key', 'path', 'unit'] as const).map((key) => (
            <AdminField key={key}>
              {t[key]}
              <Input
                value={f[key]}
                spellCheck={false}
                autoComplete="off"
                placeholder={
                  { key: 'usage_units', path: 'data.final_unit_deduction', unit: 'credit' }[key]
                }
                onChange={(event) =>
                  change(
                    fields.map((row, j) => (i === j ? { ...row, [key]: event.target.value } : row)),
                  )
                }
              />
            </AdminField>
          ))}
          <Button
            type="button"
            variant="secondary"
            onClick={() => change(fields.filter((_, j) => i !== j))}
          >
            {t.remove}
          </Button>
        </div>
      ))}
      <div>
        <Button
          type="button"
          variant="secondary"
          disabled={fields.length >= 12}
          onClick={() => change([...fields, { key: 'usage_', path: '', unit: 'credit' }])}
        >
          {t.add}
        </Button>
      </div>
    </div>
  )
}
