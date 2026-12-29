import { useRef, useState, type Ref } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { Input } from '@opengencanvas/ui/components/ui/input'

export function NodeTitle({
  value,
  writable,
  commit,
  buttonRef,
}: {
  value: string
  writable: boolean
  commit: (value: string) => void
  buttonRef?: Ref<HTMLButtonElement>
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const canceled = useRef(false)
  return editing && writable ? (
    <Input
      ref={(element) => {
        if (element && document.activeElement !== element) {
          element.focus()
          element.select()
        }
      }}
      aria-label="节点名称"
      className="nodrag nopan h-8 max-w-full rounded-[var(--radius-control)] px-2 py-0 text-sm focus-visible:outline-none"
      value={draft}
      readOnly={!writable}
      maxLength={200}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (!canceled.current) commit(draft)
        setEditing(false)
      }}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.nativeEvent.isComposing) return
        if (event.key === 'Escape') {
          canceled.current = true
          setEditing(false)
        }
        if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}
    />
  ) : (
    <Tooltip content={value}>
      <Button
        ref={buttonRef}
        variant="ghost"
        disabled={!writable}
        className="nodrag nopan h-8 min-w-0 justify-start truncate rounded-[var(--radius-control)] px-1 text-sm font-normal text-inherit"
        onClick={(event) => {
          event.stopPropagation()
          canceled.current = false
          setDraft(value)
          setEditing(true)
        }}
      >
        {value}
      </Button>
    </Tooltip>
  )
}
