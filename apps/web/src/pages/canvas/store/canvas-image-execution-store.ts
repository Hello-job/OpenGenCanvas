import { createStore } from 'zustand/vanilla'
import type { ImageTaskInput } from '@opengencanvas/client/types/image-generation'

export type ImageSubmission = {
  input: ImageTaskInput
  pending: boolean
  error?: string
  errorCode?: string
  quotedAmount?: string
  retryable?: boolean
}

// Only local bindings and submission recovery live here; task entities belong to Query.
export function createImageExecutionStore() {
  return createStore(() => ({
    nodeTasks: {} as Record<string, string>,
    submissions: {} as Record<string, ImageSubmission | undefined>,
  }))
}
