import { studioMessages } from '@/i18n/messages/studio'
import { useState } from 'react'
import { useStore } from 'zustand'
import {
  Box,
  Camera,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Folder,
  Lightbulb,
} from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { StudioSession } from '@/pages/studio/store/studio-session'

export function StudioSceneTree({ session }: { session: StudioSession }) {
  const tree = useStore(session.store, (s) => s.tree),
    selected = useStore(session.store, (s) => s.selectedId)
  const [collapsed, setCollapsed] = useState(new Set<string>())
  const hidden = new Set<string>(),
    parents = new Set(tree.map((row) => row.parentId))
  for (const row of tree)
    if (row.parentId && (collapsed.has(row.parentId) || hidden.has(row.parentId)))
      hidden.add(row.id)
  const visible = tree.filter((row) => !hidden.has(row.id))
  const tabStop = visible.some((row) => row.id === selected) ? selected : visible[0]?.id
  return (
    <div role="tree" aria-label={studioMessages.sceneObjects} className="py-2 text-sm">
      {visible.map((row, index) => {
        const children = parents.has(row.id),
          folded = collapsed.has(row.id)
        const Icon =
          row.kind === 'camera'
            ? Camera
            : row.kind === 'light'
              ? Lightbulb
              : row.kind === 'group'
                ? Folder
                : Box
        return (
          <div
            key={row.id}
            role="treeitem"
            aria-label={row.name}
            tabIndex={row.id === tabStop ? 0 : -1}
            data-studio-tree-id={row.id}
            onFocus={(event) => {
              if (event.target === event.currentTarget)
                session.store.setState({ selectedId: row.id })
            }}
            onKeyDown={(event) => {
              if (
                ![
                  'ArrowDown',
                  'ArrowUp',
                  'Home',
                  'End',
                  'ArrowLeft',
                  'ArrowRight',
                  'Enter',
                  ' ',
                ].includes(event.key)
              )
                return
              event.preventDefault()
              let id: string | undefined
              if (event.key === 'ArrowDown')
                id = visible[Math.min(index + 1, visible.length - 1)]?.id
              else if (event.key === 'ArrowUp') id = visible[Math.max(index - 1, 0)]?.id
              else if (event.key === 'Home') id = visible[0]?.id
              else if (event.key === 'End') id = visible.at(-1)?.id
              else if (event.key === 'ArrowLeft') {
                if (children && !folded) setCollapsed((old) => new Set([...old, row.id]))
                else id = row.parentId
              } else if (event.key === 'ArrowRight' && children) {
                if (folded)
                  setCollapsed((old) => {
                    const next = new Set(old)
                    next.delete(row.id)
                    return next
                  })
                else id = visible[index + 1]?.id
              } else session.store.setState({ selectedId: row.id })
              if (id)
                event.currentTarget.parentElement
                  ?.querySelector<HTMLElement>(`[data-studio-tree-id="${CSS.escape(id)}"]`)
                  ?.focus()
            }}
            aria-selected={row.id === selected}
            aria-expanded={children ? !folded : undefined}
            aria-level={row.depth + 1}
            className={cn(
              'group flex min-h-8 items-center pr-1 outline-none focus-visible:ring-1 focus-visible:ring-contrast/30 focus-visible:ring-inset',
              row.id === selected && 'bg-contrast/8',
            )}
            style={{ paddingLeft: Math.min(row.depth, 8) * 12 + 4 }}
          >
            {children ? (
              <IconButton
                className="size-8"
                tabIndex={-1}
                aria-label={folded ? '展开对象' : '折叠对象'}
                onClick={() =>
                  setCollapsed((old) => {
                    const next = new Set(old)
                    if (next.has(row.id)) next.delete(row.id)
                    else next.add(row.id)
                    return next
                  })
                }
              >
                {folded ? <ChevronRight /> : <ChevronDown />}
              </IconButton>
            ) : (
              <span className="w-8 shrink-0" />
            )}
            <Button
              tabIndex={-1}
              variant="ghost"
              size="sm"
              className={cn(
                'h-8 min-w-0 flex-1 justify-start rounded-none px-1 text-left text-contrast/65',
                row.id === selected && 'text-contrast',
              )}
              onClick={() => session.store.setState({ selectedId: row.id })}
            >
              <Icon className="size-3.5 shrink-0" />
              <span className="truncate">{row.name}</span>
            </Button>
            <IconButton
              tabIndex={-1}
              aria-label={`${row.visible ? '隐藏' : '显示'} ${row.name}`}
              className="size-8 opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100"
              onClick={() => session.update(row, { visible: !row.visible })}
            >
              {row.visible ? <Eye /> : <EyeOff />}
            </IconButton>
          </div>
        )
      })}
    </div>
  )
}
