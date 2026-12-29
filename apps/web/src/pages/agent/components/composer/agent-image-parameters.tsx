import type { AgentMediaOptions } from '@opengencanvas/client/types/agent'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { ToolParameter } from '@opengencanvas/ui/components/platform/tool-parameter'
import { agentImageSelection } from '@/pages/agent/utils/media-selection'

type Selection = NonNullable<AgentMediaOptions['imageModels']>[number]

export function AgentImageParameters({
  model,
  selection,
  disabled,
  onChange,
}: {
  model: ModelTemplate
  selection: Selection
  disabled: boolean
  onChange: (selection: Selection) => void
}) {
  const fields = model.fields.filter((field) => field.key === 'resolution' || field.key === 'ratio')
  if (!fields.length) return null
  const current = agentImageSelection(model, selection)
  return (
    <fieldset className="flex min-w-0 flex-wrap gap-2 px-2 pb-2 pl-12 text-sm">
      <legend className="sr-only">{model.name} 图片规格</legend>
      {fields.map((field) => (
        <ToolParameter
          key={field.key}
          field={field}
          value={current.imageParameters?.[field.key as 'resolution' | 'ratio']}
          disabled={disabled}
          onChange={(value) => {
            if (typeof value !== 'string') return
            onChange({
              ...current,
              imageParameters: { ...current.imageParameters, [field.key]: value },
            })
          }}
        />
      ))}
    </fieldset>
  )
}
