import type { CanvasMediaQuote } from '@/pages/canvas/editor/image/generation'
import { createContext } from 'react'

export const ImageGenerationContext = createContext<{
  submit: (id: string, quote?: CanvasMediaQuote) => Promise<void>
  refresh: () => void
  error: string
} | null>(null)
