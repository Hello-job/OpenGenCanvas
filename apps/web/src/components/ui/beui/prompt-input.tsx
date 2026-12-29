'use client'
// beui.dev/components/agents/prompt-input

import { ArrowUp, Square } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import {
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  type TextareaHTMLAttributes,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { SPRING_SWAP } from '@opengencanvas/ui/lib/beui/ease'
import { cn } from '@opengencanvas/ui/lib/utils'

export interface PromptInputProps extends Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  'value' | 'defaultValue' | 'onChange' | 'onSubmit' | 'children'
> {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  onSubmit?: (value: string) => void | Promise<void>
  inputRef?: RefObject<HTMLTextAreaElement | null>
  submitDisabled?: boolean
  stopDisabled?: boolean
  loading?: boolean
  onStop?: () => void
  minRows?: number
  maxRows?: number
  leadingAction?: ReactNode
  editor?: ReactNode
  beforeInput?: ReactNode
  onRequestFocus?: () => void
  className?: string
  compact?: boolean
  submitVariant?: 'primary' | 'brand'
  submitClassName?: string
  submitLabel?: string
  submitTooltip?: boolean
}

export function PromptInput({
  value,
  defaultValue = '',
  onValueChange,
  onSubmit,
  inputRef,
  submitDisabled = false,
  stopDisabled = false,
  loading = false,
  onStop,
  minRows = 2,
  maxRows = 8,
  leadingAction,
  editor,
  beforeInput,
  onRequestFocus,
  className,
  compact = false,
  submitVariant = 'primary',
  submitClassName,
  submitLabel,
  submitTooltip = false,
  disabled,
  placeholder = '描述创作要求',
  'aria-label': ariaLabel = '创作要求',
  onKeyDown,
  ...textareaProps
}: PromptInputProps) {
  const reduce = useReducedMotion() ?? false
  const localRef = useRef<HTMLTextAreaElement>(null)
  const textareaRef = inputRef ?? localRef
  const measurementRef = useRef<HTMLDivElement>(null)
  const [internalValue, setInternalValue] = useState(defaultValue)
  const currentValue = value ?? internalValue
  const canSubmit = Boolean(currentValue.trim()) && !disabled && !loading && !submitDisabled
  const SubmitButton = submitTooltip ? IconButton : Button

  const resizeTextarea = useCallback(() => {
    const textarea = textareaRef.current
    const measurement = measurementRef.current
    if (!textarea || !measurement || textarea.value !== currentValue) return

    const lineHeight = 24
    const nextHeight = Math.min(
      Math.max(measurement.scrollHeight, minRows * lineHeight),
      maxRows * lineHeight,
    )
    // The textarea is border-box. Its top padding must be included even for one line.
    const style = getComputedStyle(textarea)
    const padding = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0)
    const height = `${nextHeight + padding}px`
    textarea.style.overflowY = measurement.scrollHeight > maxRows * lineHeight ? 'auto' : 'hidden'
    if (textarea.style.height !== height) textarea.style.height = height
    // oxlint-disable-next-line react/preserve-manual-memoization -- Reads current only in effects/ResizeObserver; depend on the ref object, not mutable current.
  }, [currentValue, maxRows, minRows, textareaRef])

  useLayoutEffect(() => {
    resizeTextarea()
  }, [resizeTextarea, textareaRef])

  useEffect(() => {
    const textarea = textareaRef.current
    if (!textarea || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(resizeTextarea)
    observer.observe(textarea)
    return () => observer.disconnect()
  }, [resizeTextarea, textareaRef])

  const setValue = (next: string) => {
    if (value === undefined) setInternalValue(next)
    onValueChange?.(next)
  }

  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    const prompt = currentValue.trim()
    if (!canSubmit) return

    onSubmit?.(prompt)
    if (value === undefined) setInternalValue('')
    if (onRequestFocus) onRequestFocus()
    else textareaRef.current?.focus({ preventScroll: true })
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    onKeyDown?.(event)
    if (
      event.defaultPrevented ||
      event.key !== 'Enter' ||
      event.shiftKey ||
      event.nativeEvent.isComposing
    ) {
      return
    }
    event.preventDefault()
    submit()
  }

  return (
    <form
      aria-label="发送创作要求"
      onSubmit={submit}
      className={cn(
        'relative flex w-full flex-col rounded-[var(--radius-composer)] border border-border bg-field p-3 shadow-control focus-within:border-border-strong light:bg-surface',
        !compact && 'min-h-44',
        disabled && 'opacity-60',
        className,
        compact && 'flex-row items-center gap-1 p-2',
      )}
    >
      {beforeInput}
      {!editor && (
        <div
          ref={measurementRef}
          aria-hidden="true"
          className="pointer-events-none invisible absolute inset-x-3 top-0 px-2 text-sm leading-6 [overflow-wrap:break-word] whitespace-pre-wrap"
        >
          {`${currentValue}\u200b`}
        </div>
      )}
      {compact && leadingAction && (
        <div className="flex shrink-0 items-center">{leadingAction}</div>
      )}
      {editor ?? (
        <textarea
          ref={textareaRef}
          value={currentValue}
          disabled={disabled}
          placeholder={placeholder}
          aria-label={ariaLabel}
          rows={minRows}
          {...textareaProps}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={handleKeyDown}
          className="block w-full min-w-0 resize-none [scrollbar-width:none] overflow-y-auto bg-transparent px-2 pt-1.5 text-sm leading-6 text-foreground outline-none placeholder:text-muted-foreground/55 light:placeholder:text-soft [&::-webkit-scrollbar]:hidden"
        />
      )}

      <div
        className={cn(
          'mt-auto flex min-h-8 items-center gap-1 pt-2',
          compact && 'mt-0 shrink-0 pt-0',
        )}
      >
        {!compact && leadingAction}

        <SubmitButton
          type={loading ? 'button' : 'submit'}
          variant={loading ? 'primary' : submitVariant}
          size="icon"
          disabled={loading ? !onStop || stopDisabled : !canSubmit}
          aria-label={
            loading ? (stopDisabled ? '停止中' : '停止') : (submitLabel ?? '发送创作要求')
          }
          onClick={loading ? onStop : undefined}
          className={cn(
            'ml-auto size-8 shrink-0 rounded-lg',
            !loading && submitLabel && 'w-auto gap-1 px-2.5 text-xs',
            submitClassName,
          )}
        >
          {!loading && submitLabel}
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span
              key={loading ? 'stop' : 'send'}
              initial={reduce ? { opacity: 1 } : { opacity: 0, y: 3, scale: 0.8 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, y: -3, scale: 0.8 }}
              transition={reduce ? { duration: 0 } : SPRING_SWAP}
              className="grid place-items-center"
            >
              {loading ? (
                <Square className="size-3.5 fill-current" />
              ) : (
                <ArrowUp className="size-3.5" />
              )}
            </motion.span>
          </AnimatePresence>
        </SubmitButton>
      </div>
    </form>
  )
}
