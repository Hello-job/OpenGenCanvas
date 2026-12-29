import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useContext, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { ScriptPromptDraftContext } from '@/pages/canvas/hooks/use-script-prompt-drafts'
import { scriptFieldClass } from '@/constants/canvas/script'

// A track draft is local until its debounce/blur commit. The parent keeps the
// durable canvas transaction, while the frozen value prevents late local edits
// from replacing another operation's result.
export function ScriptPromptTrackEditor({
  value,
  label,
  disabled = false,
  onCommit,
}: {
  value: string
  label: string
  disabled?: boolean
  onCommit: (value: string) => void | boolean
}) {
  const registry = useContext(ScriptPromptDraftContext)
  const [edit, setEdit] = useState<{ base: string; draft: string } | null>(null)
  const [error, setError] = useState('')
  const composing = useRef(false)
  const flush = (pending = edit) => {
    if (!pending) return true
    if (composing.current) return false
    if (disabled) {
      setError('当前只读，草稿尚未提交')
      return false
    }
    if (pending.draft === value) {
      setEdit(null)
      setError('')
      return true
    }
    if (pending.base !== value) {
      setError('提示词已更新，草稿已保留；按 Esc 使用新值')
      return false
    }
    try {
      if ([...pending.draft].length > 8000 || pending.draft.includes('\0')) {
        setError('提示词不能超过 8000 字或包含空字符')
        return false
      }
      if (onCommit(pending.draft) === false) {
        setError('未能保存，草稿已保留')
        return false
      }
      setEdit(null)
      setError('')
      return true
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '未能保存，草稿已保留')
      return false
    }
  }
  useLayoutEffect(() => registry?.register(flush))
  const flushFromEffect = useEffectEvent(flush)
  useEffect(() => {
    if (!edit || disabled) return
    const timeout = setTimeout(() => flushFromEffect(), 500)
    return () => clearTimeout(timeout)
  }, [edit, disabled])
  return (
    <div data-script-text-cell="true" className="nodrag nopan nowheel">
      <textarea
        aria-label={label}
        rows={7}
        maxLength={8000}
        readOnly={disabled}
        className={scriptFieldClass}
        value={edit?.draft ?? value}
        onChange={(event) => {
          const draft = event.target.value
          setEdit((current) => ({ base: current?.base ?? value, draft }))
          setError('')
        }}
        onCompositionStart={() => {
          composing.current = true
        }}
        onCompositionEnd={(event) => {
          composing.current = false
          const draft = event.currentTarget.value
          const pending = { base: edit?.base ?? value, draft }
          setEdit(pending)
          if (document.activeElement !== event.currentTarget) flush(pending)
        }}
        onBlur={() => {
          flush()
        }}
        onDoubleClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          event.stopPropagation()
          if (event.nativeEvent.isComposing || event.keyCode === 229) return
          if (event.key === 'Escape') {
            event.preventDefault()
            setEdit(null)
            setError('')
          } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault()
            flush()
          }
        }}
      />
      {error && <Alert className="px-2 py-1">{error}</Alert>}
    </div>
  )
}
