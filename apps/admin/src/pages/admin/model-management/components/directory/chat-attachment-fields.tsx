import { Info } from 'lucide-react'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@/components/ui/beui/input'
import { attachmentMessages as m } from '@/i18n/messages/attachment-limits'
import { AdminField } from '@/pages/admin/components/form-fields'
import { usePlatformSetting } from '@/pages/admin/settings/hooks/use-platform-setting'
import type { ChatConfig } from '../../types'

export function ChatAttachmentFields({
  value,
  onChange,
}: {
  value: ChatConfig
  onChange: (value: ChatConfig) => void
}) {
  const query = usePlatformSetting('runtime-policy')
  const policy = query.data?.policy.resource
  const fields = [
    ['maxImages', m.images, m.imageUnit, 1, 32, policy?.agentImages],
    ['maxDocuments', m.count, m.fileUnit, 0, 32, policy?.agentDocuments],
    ['maxDocumentMB', m.single, m.sizeUnit, 1, 20, policy?.agentDocumentMB],
    [
      'maxDocumentsMB',
      m.total,
      m.sizeUnit,
      value.maxDocumentMB ?? 1,
      640,
      policy?.agentDocumentsMB,
    ],
  ] as const
  const visible = fields.filter(([key]) => key !== 'maxImages' || value.supportsImages)
  const single = value.maxDocumentMB ?? policy?.agentDocumentMB
  const total = value.maxDocumentsMB ?? policy?.agentDocumentsMB
  const effectiveSingle =
    policy && single && total ? Math.min(single, total, policy.agentDocumentMB) : undefined
  return (
    <section aria-label={m.title} className="mb-4 grid gap-3 text-sm">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-2">
          <div className="flex items-center">
            <h3 className="font-semibold">{m.title}</h3>
            <Tooltip content={m.description}>
              <Button type="button" variant="ghost" size="icon" aria-label={m.help}>
                <Info className="size-3.5" />
              </Button>
            </Tooltip>
          </div>
          <span className="text-xs text-muted-foreground">
            {value.maxDocuments === 0 ? m.disabled : m.formats}
          </span>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={!visible.some(([key]) => value[key] != null)}
          onClick={() =>
            onChange({
              ...value,
              maxImages: undefined,
              maxDocuments: undefined,
              maxDocumentMB: undefined,
              maxDocumentsMB: undefined,
            })
          }
        >
          {m.reset}
        </Button>
      </div>
      {query.isError && <p className="text-muted-foreground">{m.unavailable}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {visible.map(([key, label, unit, min, max, inherited]) => (
          <AdminField key={key} className="mb-0">
            {label}（{unit}）
            <Input
              type="number"
              min={min}
              max={max}
              step={1}
              value={value[key] ?? ''}
              placeholder={inherited == null ? m.inherit : [m.inherit, inherited, unit].join(' ')}
              onChange={({ currentTarget }) =>
                onChange({
                  ...value,
                  [key]: currentTarget.value === '' ? undefined : currentTarget.valueAsNumber,
                })
              }
            />
          </AdminField>
        ))}
      </div>
      {value.maxDocuments !== 0 && effectiveSingle != null && effectiveSingle !== single && (
        <p className="text-muted-foreground">{m.effectiveSingle(effectiveSingle)}</p>
      )}
    </section>
  )
}
