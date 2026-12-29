import type { ComponentProps, ReactNode } from 'react'
import * as DialogBase from '@opengencanvas/ui/components/ui/dialog'
import * as SelectBase from '@opengencanvas/ui/components/ui/beui/select'
import { Tooltip, TooltipProvider as Provider } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { cn } from '@opengencanvas/ui/lib/utils'
export const Dialog = DialogBase.Root,
  DialogTitle = DialogBase.Title
export function DialogDescription(p: ComponentProps<'p'>) {
  return <p {...p} />
}
export function DialogContent({
  className,
  children,
  ...p
}: ComponentProps<typeof DialogBase.Content> & {
  showCloseButton?: boolean
  overlayClassName?: string
}) {
  const { showCloseButton: _, overlayClassName, ...props } = p
  return (
    <DialogBase.Portal>
      <DialogBase.Overlay className={cn('fixed inset-0 z-[150] bg-black/70', overlayClassName)} />
      <DialogBase.Content
        data-image-editor-dialog
        aria-describedby={undefined}
        className={cn(
          'fixed top-1/2 left-1/2 z-[151] max-h-[90vh] -translate-1/2 overflow-auto rounded-dialog border border-line bg-panel p-4',
          className,
        )}
        {...props}
      >
        {children}
      </DialogBase.Content>
    </DialogBase.Portal>
  )
}
export function Textarea(p: ComponentProps<'textarea'>) {
  return <textarea {...p} />
}
export function TooltipProvider({
  children,
}: {
  children: ReactNode
  disableHoverableContent?: boolean
}) {
  return <Provider>{children}</Provider>
}
export { Tooltip as TooltipLabel }
export const Select = SelectBase.Select,
  SelectValue = SelectBase.SelectValue,
  SelectTrigger = SelectBase.SelectTrigger
export function SelectContent(p: ComponentProps<typeof SelectBase.SelectContent>) {
  return <SelectBase.SelectContent {...p} className={cn('z-[170]', p.className)} />
}
export function SelectItem({
  children,
  ...p
}: Omit<ComponentProps<typeof SelectBase.SelectItem>, 'label'>) {
  return (
    <SelectBase.SelectItem {...p} label={typeof children === 'string' ? children : p.value}>
      {children}
    </SelectBase.SelectItem>
  )
}
