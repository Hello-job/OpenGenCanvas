import type { ReactNode } from 'react'
import { ErrorToast } from '@openmera/ui/components/ui/toast-provider'

export function FormError({ children }: { children?: ReactNode }) {
  return <ErrorToast message={children} />
}
