import { Input } from '@/components/ui/beui/input'
import { useEffect, useState, type ReactNode, type ComponentProps } from 'react'
import { cn } from '@opengencanvas/ui/lib/utils'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleIndicator,
  CollapsibleTrigger,
} from '@opengencanvas/ui/components/ui/beui/collapsible'

export function AdminField({ className, htmlFor, children, ...props }: ComponentProps<'label'>) {
  return (
    <label
      htmlFor={htmlFor}
      className={cn(
        'mb-(--admin-field-gap) grid min-w-0 gap-1.5 text-xs font-medium text-soft',
        className,
      )}
      {...props}
    >
      {children}
    </label>
  )
}

export function AdminFieldGroup({
  title,
  children,
  className,
}: {
  title: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <fieldset className={cn('m-0 min-w-0 border-0 p-0', className)}>
      <legend className="mb-3 max-w-full p-0 text-sm font-semibold break-words">{title}</legend>
      {children}
    </fieldset>
  )
}

export function AdminDisclosure({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <Collapsible className="admin-disclosure rounded-menu border border-line">
      <CollapsibleTrigger className="rounded-menu px-3 py-2.5 text-soft hover:bg-accent hover:text-foreground">
        {title}
        <CollapsibleIndicator />
      </CollapsibleTrigger>
      <CollapsibleContent contentClassName="p-3">{children}</CollapsibleContent>
    </Collapsible>
  )
}

export function AdminSection({
  title,
  action,
  className,
  children,
}: {
  title: ReactNode
  action?: ReactNode
  className?: string
  children: ReactNode
}) {
  return (
    <section className={cn('grid min-w-0 gap-3', className)}>
      <header className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h3 className="min-w-0 text-sm font-semibold break-words">{title}</h3>
        {action}
      </header>
      {children}
    </section>
  )
}

export function AdminNumber({
  value,
  onChange,
  min,
  max,
  step = 1,
  label,
}: {
  value: number
  onChange: (value: number) => void
  min: number
  max: number
  step?: number
  label?: string
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  return (
    <Input
      type="number"
      aria-label={label}
      min={min}
      max={max}
      step={step}
      required
      value={draft}
      onBlur={() => {
        if (!draft) setDraft(String(value))
      }}
      onChange={(e) => {
        setDraft(e.target.value)
        if (e.target.value !== '' && Number.isFinite(e.target.valueAsNumber))
          onChange(e.target.valueAsNumber)
      }}
    />
  )
}
