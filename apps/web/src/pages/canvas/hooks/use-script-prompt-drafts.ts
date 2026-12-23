import { createContext, useMemo, useRef } from 'react'

type PromptDrafts = {
  register: (flush: () => boolean) => () => void
  flush: () => boolean
}

export const ScriptPromptDraftContext = createContext<PromptDrafts | null>(null)

export function useScriptPromptDrafts(): PromptDrafts {
  const pending = useRef(new Set<() => boolean>())
  return useMemo(
    () => ({
      register: (flush: () => boolean) => {
        pending.current.add(flush)
        return () => {
          pending.current.delete(flush)
        }
      },
      flush: () => {
        let saved = true
        // Flush every track even if an earlier track reports a conflict.
        for (const flush of pending.current) if (!flush()) saved = false
        return saved
      },
    }),
    [],
  )
}
