import { imageTemplateMessages as messages } from '@/i18n/messages/image-templates'
import { Plus, Trash2, Info } from 'lucide-react'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { IconButton } from '@openmera/ui/components/ui/button'
import { Input, Textarea } from '@/components/ui/beui/input'

import { Checkbox } from '@openmera/ui/components/ui/beui/checkbox'
import { Tooltip } from '@openmera/ui/components/ui/beui/tooltip'
import type { ImageTemplateVariable } from '@openmera/client/types/image-creations'

export function TemplateVariablesEditor({
  value,
  onChange,
  disabled,
}: {
  value: ImageTemplateVariable[]
  onChange: (value: ImageTemplateVariable[]) => void
  disabled: boolean
}) {
  const patch = (index: number, next: Partial<ImageTemplateVariable>) =>
    onChange(value.map((field, i) => (i === index ? { ...field, ...next } : field)))
  return (
    <section aria-label={messages.templateVariables} className="mb-5 space-y-3">
      <div className="flex items-center gap-2">
        <span className="flex-1">{messages.variables}</span>
        <Tooltip content={messages.variableFormatHelp}>
          <IconButton aria-label={messages.variableFormat} disabled={disabled}>
            <Info />
          </IconButton>
        </Tooltip>
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled || value.length >= 12}
          onClick={() =>
            onChange([
              ...value,
              {
                key: `field_${value.length + 1}`,
                label: '',
                defaultValue: '',
                required: false,
                options: [],
              },
            ])
          }
        >
          <Plus className="size-3.5" />
          {messages.addVariable}
        </Button>
      </div>
      {value.map((field, index) => (
        <div key={index} className="space-y-3 rounded-lg border border-line p-3">
          <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
            <label className="grid gap-2">
              {messages.variableKey}
              <Input
                value={field.key}
                disabled={disabled}
                maxLength={32}
                onChange={(event) => patch(index, { key: event.target.value })}
              />
            </label>
            <label className="grid gap-2">
              {messages.name}
              <Input
                value={field.label}
                disabled={disabled}
                maxLength={40}
                onChange={(event) => patch(index, { label: event.target.value })}
              />
            </label>
            <IconButton
              aria-label={messages.removeVariable(index + 1)}
              disabled={disabled}
              onClick={() => onChange(value.filter((_, i) => i !== index))}
              className="self-end"
            >
              <Trash2 />
            </IconButton>
          </div>
          <label className="grid gap-2">
            {messages.options}
            <Textarea
              disabled={disabled}
              rows={2}
              value={field.options.join('\n')}
              onChange={(event) =>
                patch(index, { options: event.target.value ? event.target.value.split('\n') : [] })
              }
              className="rounded-lg border border-line bg-field p-2 outline-none focus:border-border-strong"
            />
          </label>
          <label className="grid gap-2">
            {messages.defaultValue}
            <Input
              disabled={disabled}
              maxLength={2000}
              value={field.defaultValue}
              onChange={(event) => patch(index, { defaultValue: event.target.value })}
            />
          </label>
          <Checkbox
            label={messages.required}
            disabled={disabled}
            checked={field.required}
            onCheckedChange={(required) => patch(index, { required })}
          />
        </div>
      ))}
    </section>
  )
}
