import { Input } from '@/components/ui/beui/input'
import { imageTiers as t } from '@/i18n/messages/image-tiers'
import type { components } from '@opengencanvas/contracts'

type Tiers = components['schemas']['GPTImageTierConfig']
const steps = ['mediumStep', 'highStep', 'xhighStep', 'maxStep'] as const

export function GPTImageTierFields({
  value,
  disabled,
  onChange,
}: {
  value: Tiers
  disabled: boolean
  onChange: (value: Tiers) => void
}) {
  const input = (key: keyof Tiers, label: string) => (
    <Input
      aria-label={label}
      type="number"
      required
      min={key === 'base' ? 0 : 1}
      max={1000000}
      step={1}
      disabled={disabled}
      value={Number.isFinite(value[key]) ? value[key] : ''}
      onChange={(event) => onChange({ ...value, [key]: event.target.valueAsNumber })}
    />
  )
  const valid =
    Object.values(value).every((n) => Number.isInteger(n) && n <= 1_000_000) &&
    value.base >= 0 &&
    value.resolutionStep > 0 &&
    steps.every((key) => value[key] > 0)
  // Example only. With automatic pricing the actual base comes from the quote.
  const prices = [value.base || 7]
  for (const key of steps) prices.push(prices[prices.length - 1] + value[key])
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid content-start gap-1.5">
          {t.base}
          {input('base', t.base)}
          <span className="text-xs text-muted-foreground">{value.base ? t.fixed : t.dynamic}</span>
        </label>
        <label className="grid content-start gap-1.5">
          {t.resolutionStep}
          {input('resolutionStep', t.resolutionStep)}
          <span className="text-xs text-muted-foreground">{t.resolutionHint}</span>
        </label>
      </div>
      <div className="min-w-0 overflow-x-auto">
        <table aria-label={t.preview} className="w-full text-right tabular-nums">
          <thead className="text-muted-foreground">
            <tr>
              <th className="py-2 text-left font-medium">{t.quality}</th>
              <th className="w-28 text-left font-medium">{t.step}</th>
              {['1K', '2K', '4K'].map((label) => (
                <th key={label} className="pl-2 font-medium">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {t.qualityNames.map((label, index) => (
              <tr key={label} className="border-t border-line">
                <th scope="row" className="py-3 pr-2 text-left font-medium whitespace-nowrap">
                  {label}
                </th>
                <td className="py-1.5 text-left">
                  {index ? input(steps[index - 1], t.stepLabel(label)) : '—'}
                </td>
                {[0, 1, 2].map((level) => (
                  <td key={level} className="pl-2">
                    {valid ? prices[index] + level * value.resolutionStep : '—'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted-foreground">{t.note}</p>
    </>
  )
}
