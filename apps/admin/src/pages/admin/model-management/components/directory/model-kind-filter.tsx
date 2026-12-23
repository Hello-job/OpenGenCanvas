import { Button } from '@openmera/ui/components/ui/beui/button/base'
import type { GatewayItem } from '@/pages/admin/metering/types'

type ModelKind = GatewayItem['model']['kind']

const options = [
  { kind: undefined, label: '全部' },
  { kind: 'chat', label: 'LLM' },
  { kind: 'image', label: '图片' },
  { kind: 'video', label: '视频' },
  { kind: 'audio', label: '音频' },
] as const

export function ModelKindFilter({
  value,
  onChange,
  mediaOnly = false,
  allLabel = '全部',
}: {
  value?: string
  onChange: (kind: ModelKind | undefined) => void
  mediaOnly?: boolean
  allLabel?: string
}) {
  return (
    <div role="group" aria-label="筛选模型类型" className="mb-3 flex flex-wrap gap-1">
      {options
        .filter(({ kind }) => !mediaOnly || kind !== 'chat')
        .map(({ kind, label }) => (
          <Button
            type="button"
            key={kind ?? 'all'}
            size="sm"
            variant={kind === value ? 'secondary' : 'ghost'}
            aria-pressed={kind === value}
            onClick={() => onChange(kind)}
          >
            {kind ? label : allLabel}
          </Button>
        ))}
    </div>
  )
}
