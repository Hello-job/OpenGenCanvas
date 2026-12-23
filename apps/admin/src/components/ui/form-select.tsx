import { FieldError } from '@openmera/ui/components/ui/field-error'
import {
  Children,
  isValidElement,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@openmera/ui/components/ui/beui/select'
import { cn } from '@openmera/ui/lib/utils'

type Option = ComponentProps<'option'>
type FormSelectProps = Omit<
  ComponentProps<'select'>,
  'onChange' | 'multiple' | 'size' | 'value' | 'defaultValue'
> & {
  value: string
  onValueChange: (value: string) => void
  renderOptionIcon?: (value: string) => ReactNode
}

function OptionLabel({ icon, children }: { icon?: ReactNode; children: ReactNode }) {
  return (
    <span className="flex min-w-0 items-center gap-2">
      {icon && (
        <span
          aria-hidden="true"
          className="flex size-3.5 shrink-0 items-center justify-center text-soft [&_img]:size-3.5 [&_svg]:size-3.5"
        >
          {icon}
        </span>
      )}
      <span className="min-w-0 truncate">{children}</span>
    </span>
  )
}

// Compose the existing Beui select while retaining native required/fieldset semantics.
// Option elements are declarative data only; the visible menu is the Beui listbox.
export function FormSelect({
  children,
  value,
  onValueChange,
  renderOptionIcon,
  className,
  disabled,
  required,
  name,
  id,
  'aria-label': ariaLabel,
  ...props
}: FormSelectProps) {
  const root = useRef<HTMLDivElement>(null)
  const errorId = useId()
  const [invalid, setInvalid] = useState(false)
  const options = Children.toArray(children).filter(isValidElement<Option>)
  const selected = options.find((option) => String(option.props.value ?? '') === value)
  const focusTrigger = () => root.current?.querySelector('button')?.focus()
  return (
    <div ref={root} className="relative min-w-0">
      <Select
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          if (root.current?.querySelector('button')?.matches(':disabled')) return
          setInvalid(false)
          onValueChange(next)
        }}
      >
        <SelectTrigger
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          aria-describedby={invalid ? errorId : undefined}
          className={cn(
            'h-10 rounded-lg border-line bg-field px-3 text-left focus-visible:ring-1 focus-visible:ring-foreground/30',
            invalid && 'border-warning',
            className,
          )}
        >
          <OptionLabel icon={renderOptionIcon?.(value)}>
            {selected?.props.children ?? '—'}
          </OptionLabel>
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem
              key={String(option.props.value ?? '')}
              value={String(option.props.value ?? '')}
              disabled={option.props.disabled}
              label={Children.toArray(option.props.children).join('')}
            >
              <OptionLabel icon={renderOptionIcon?.(String(option.props.value ?? ''))}>
                {option.props.children}
              </OptionLabel>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <select
        {...props}
        id={id}
        name={name}
        value={value}
        disabled={disabled}
        required={required}
        aria-hidden="true"
        tabIndex={-1}
        className="pointer-events-none absolute inset-0 size-full opacity-0"
        onFocus={focusTrigger}
        onChange={(event) => onValueChange(event.target.value)}
        onInvalid={(event) => {
          event.preventDefault()
          setInvalid(true)
          focusTrigger()
        }}
      >
        {children}
      </select>
      {invalid && (
        <FieldError id={errorId} className="mt-2">
          请选择{ariaLabel ?? '选项'}
        </FieldError>
      )}
    </div>
  )
}
