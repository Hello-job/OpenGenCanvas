import type { ReactNode } from 'react'
import { ErrorToast } from '@opengencanvas/ui/components/ui/toast-provider'

export function FormError({ children }: { children?: ReactNode }) {
  return <ErrorToast message={children} />
}
