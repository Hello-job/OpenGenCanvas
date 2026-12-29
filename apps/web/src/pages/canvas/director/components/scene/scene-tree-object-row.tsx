import { Box, Camera, Copy, Ellipsis, Eye, EyeOff, Pencil, Trash2, UserRound } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { DirectorSceneObject } from '@/types/director'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { cn } from '@opengencanvas/ui/lib/utils'

type DirectorSceneTreeObjectRowProps = {
  activeCamera: boolean
  canDelete: boolean
  object: DirectorSceneObject
  selected: boolean
}

export function DirectorSceneTreeObjectRow({
  activeCamera,
  canDelete,
  object,
  selected,
}: DirectorSceneTreeObjectRowProps) {
  const [renaming, setRenaming] = useState(false)
  const renamePending = useRef(false)
  const [draftName, setDraftName] = useState(object.name)
  const duplicateObject = useDirectorDeskSessionStore((state) => state.duplicateObject)
  const removeObject = useDirectorDeskSessionStore((state) => state.removeObject)
  const setActiveCamera = useDirectorDeskSessionStore((state) => state.setActiveCamera)
  const setSelectedObjectId = useDirectorDeskSessionStore((state) => state.setSelectedObjectId)
  const selectCharacterCrowd = useDirectorDeskSessionStore((state) => state.selectCharacterCrowd)
  const updateObject = useDirectorDeskSessionStore((state) => state.updateObject)
  const visible = object.visible !== false
  const ObjectIcon =
    object.kind === 'character' ? UserRound : object.kind === 'camera' ? Camera : Box

  const selectObject = () => {
    if (object.kind === 'camera') {
      setActiveCamera(object.id)
      return
    }
    if (object.crowdId) {
      selectCharacterCrowd(object.crowdId)
      return
    }
    setSelectedObjectId(object.id)
  }

  const startRenaming = () => {
    setDraftName(object.name)
    setRenaming(true)
  }

  const finishRenaming = () => {
    const nextName = draftName.trim()
    if (nextName && nextName !== object.name) {
      updateObject(object.id, { name: nextName })
    }
    setRenaming(false)
  }

  return (
    <div
      className={cn(
        'group flex h-9 items-center rounded-[var(--radius-control)] transition-colors hover:bg-contrast/6',
        selected && 'bg-contrast/10 hover:bg-contrast/12',
      )}
    >
      {renaming ? (
        <Input
          ref={(input) => {
            if (input && document.activeElement !== input) input.focus()
          }}
          data-director-inline-rename="true"
          aria-label={`重命名 ${object.name}`}
          value={draftName}
          className="ml-1 h-8 min-w-0 flex-1 border-border bg-black/30 px-2 text-sm"
          onBlur={finishRenaming}
          onChange={(event) => setDraftName(event.currentTarget.value)}
          onFocus={(event) => event.currentTarget.select()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              event.stopPropagation()
              finishRenaming()
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              setRenaming(false)
            }
          }}
        />
      ) : (
        <button
          type="button"
          className={cn(
            'flex h-full min-w-0 flex-1 items-center gap-2 px-2 text-left text-sm text-contrast/58 outline-none focus-visible:ring-2 focus-visible:ring-contrast/25 focus-visible:ring-inset light:text-muted-foreground',
            selected && 'text-contrast',
            !visible && 'text-contrast/30 light:text-muted-foreground',
          )}
          onClick={selectObject}
          onDoubleClick={(event) => {
            if (!object.crowdId) return
            event.stopPropagation()
            setSelectedObjectId(object.id)
          }}
        >
          <ObjectIcon className="size-3.5 shrink-0" />
          <span className="truncate">{object.name}</span>
          {activeCamera ? (
            <span
              className="ml-auto size-1.5 shrink-0 rounded-full bg-contrast/70 group-focus-within:hidden group-hover:hidden"
              aria-label="当前机位"
            />
          ) : null}
        </button>
      )}
      <div
        className={cn(
          'mr-1 shrink-0',
          selected ? 'block' : 'hidden group-focus-within:block group-hover:block',
        )}
      >
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              size="icon"
              variant="ghost"
              className="size-8 rounded-[var(--radius-control)] text-contrast/60 light:text-muted-foreground"
              aria-label={`操作 ${object.name}`}
            >
              <Ellipsis className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="right"
            align="start"
            onCloseAutoFocus={(event) => {
              if (renamePending.current) {
                event.preventDefault()
                renamePending.current = false
              }
            }}
          >
            <DropdownMenuItem onSelect={() => duplicateObject(object.id)}>
              <Copy />
              复制
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => {
                renamePending.current = true
                startRenaming()
              }}
            >
              <Pencil />
              重命名
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => updateObject(object.id, { visible: !visible })}>
              {visible ? <EyeOff /> : <Eye />}
              {visible ? '隐藏' : '显示'}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={!canDelete}
              onSelect={() => {
                if (canDelete) removeObject(object.id)
              }}
            >
              <Trash2 />
              删除
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}
