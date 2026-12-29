import { useRef } from 'react'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@/components/ui/beui/input'
import { AdminField } from '@/pages/admin/components/form-fields'
import { FormSelect } from '@/components/ui/form-select'
import { modelFlow } from '@/i18n/messages/model-flow'
import { samplePoll, type PollConfig } from '../../utils/manifest-poll'

const t = modelFlow.poll
export function PollFields({
  poll,
  dependent,
  change,
}: {
  poll?: PollConfig
  dependent: boolean
  change: (next?: PollConfig) => void
}) {
  const last = useRef<PollConfig | undefined>(undefined)
  const states = Object.entries(poll?.states ?? {})
  const updateStates = (rows: typeof states) => {
    if (poll) change({ ...poll, states: Object.fromEntries(rows) })
  }
  return (
    <div className="mb-4 grid gap-3 sm:col-span-2">
      <Checkbox
        label={t.toggle}
        checked={!!poll}
        disabled={dependent}
        onCheckedChange={(enabled) => {
          if (!enabled) last.current = poll
          change(enabled ? (last.current ?? samplePoll()) : undefined)
        }}
      />
      {dependent && <p className="text-xs text-muted-foreground">{t.dependent}</p>}
      {poll && (
        <>
          <p className="text-xs leading-5 text-muted-foreground">{t.hint}</p>
          <div className="grid gap-x-4 sm:grid-cols-2">
            {(['idPath', 'statusPath', 'path', 'idQuery'] as const).map((key) => (
              <AdminField key={key}>
                {t[key]}
                <Input
                  required={key !== 'idQuery'}
                  value={typeof poll[key] === 'string' ? poll[key] : ''}
                  autoCapitalize="none"
                  spellCheck={false}
                  onChange={(e) => change({ ...poll, [key]: e.target.value })}
                />
              </AdminField>
            ))}
          </div>
          <p className="text-xs leading-5 text-muted-foreground">{t.pathHint}</p>
          {states.map(([from, to], i) => (
            <div
              key={i}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2"
            >
              <Input
                aria-label={t.from + ' ' + (i + 1)}
                required
                placeholder={t.from}
                value={from}
                autoCapitalize="none"
                spellCheck={false}
                onChange={(e) => {
                  const key = e.target.value
                  if (key !== from && Object.hasOwn(poll.states, key)) {
                    e.target.setCustomValidity(t.duplicate)
                    e.target.reportValidity()
                    e.target.setCustomValidity('')
                    return
                  }
                  updateStates(states.map((entry, j) => (i === j ? [key, to] : entry)))
                }}
              />
              <FormSelect
                aria-label={t.to + ' ' + (i + 1)}
                value={typeof to === 'string' ? to : ''}
                onValueChange={(value) =>
                  updateStates(
                    states.map((entry, j) => (i === j ? [from, value as typeof to] : entry)),
                  )
                }
              >
                {Object.entries(t.states).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </FormSelect>
              <Button
                size="sm"
                type="button"
                variant="ghost"
                onClick={() => updateStates(states.filter((_, j) => i !== j))}
              >
                {t.remove}
              </Button>
            </div>
          ))}
          <div>
            <Button
              variant="secondary"
              type="button"
              disabled={states.length >= 32 || states.some(([key]) => !key)}
              onClick={() => updateStates([...states, ['', 'processing']])}
            >
              {t.add}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
