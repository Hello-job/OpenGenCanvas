import { Box, Camera, ChevronDown, ChevronRight, Layers3, Search, UserRound } from 'lucide-react'
import { useMemo, useState } from 'react'

import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { DirectorSceneTreeObjectRow } from '@/pages/canvas/director/components/scene/scene-tree-object-row'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

const hierarchyGroups = [
  { id: 'characters' as const, label: '角色', kind: 'character' as const },
  { id: 'cameras' as const, label: '摄像机', kind: 'camera' as const },
  { id: 'props' as const, label: '道具', kind: 'cube' as const },
]

export function DirectorSceneTree() {
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    cameras: true,
    characters: true,
    props: true,
  })
  const project = useDirectorDeskSessionStore((state) => state.project)
  const selectedObjectId = useDirectorDeskSessionStore((state) => state.selectedObjectId)
  const selectedCrowdId = useDirectorDeskSessionStore((state) => state.selectedCrowdId)
  const normalizedQuery = query.trim().toLowerCase()
  const groups = useMemo(
    () =>
      hierarchyGroups.map((group) => ({
        ...group,
        objects: (project?.objects ?? []).filter(
          (object) =>
            (object.kind === group.kind || (group.kind === 'cube' && object.kind === 'model')) &&
            (!normalizedQuery || object.name.toLowerCase().includes(normalizedQuery)),
        ),
      })),
    [normalizedQuery, project?.objects],
  )
  const cameraCount = project?.objects.filter((object) => object.kind === 'camera').length ?? 0

  return (
    <aside className="flex min-h-0 w-full flex-col px-3 py-3">
      <div className="mb-3 flex items-center gap-2 px-1">
        <span className="grid size-7 place-items-center rounded-[var(--radius-control)] bg-contrast/8 text-contrast/72">
          <Layers3 className="size-3.5" />
        </span>
        <div>
          <h2 className="text-sm font-semibold text-contrast">对象</h2>
          <p className="text-sm text-contrast/35 light:text-muted-foreground">
            {project?.objects.length ?? 0} 个对象
          </p>
        </div>
      </div>
      <label className="relative block">
        <Search className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 text-contrast/42 light:text-muted-foreground" />
        <Input
          aria-label="搜索场景内容"
          value={query}
          onChange={(event) => setQuery(event.currentTarget.value)}
          placeholder="搜索场景内容"
          className="h-9 bg-contrast/6 pr-9 text-sm"
        />
      </label>
      <div className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto">
        {groups.map((group) => {
          const open = expanded[group.id] ?? true
          const GroupIcon =
            group.kind === 'character' ? UserRound : group.kind === 'camera' ? Camera : Box
          return (
            <section key={group.id} aria-label={`${group.label}层级`}>
              <Button
                type="button"
                variant="ghost"
                className="h-8 w-full justify-start gap-1.5 px-1.5 text-sm text-contrast/62"
                onClick={() =>
                  setExpanded((current) => ({
                    ...current,
                    [group.id]: !open,
                  }))
                }
              >
                {open ? (
                  <ChevronDown className="size-3.5" />
                ) : (
                  <ChevronRight className="size-3.5" />
                )}
                <GroupIcon className="size-3.5" />
                <span>{group.label}</span>
                <span className="ml-auto text-sm text-contrast/28 light:text-muted-foreground">
                  {group.objects.length}
                </span>
              </Button>
              {open ? (
                <div className="mt-0.5 ml-4 border-l border-line pl-2">
                  {group.objects.map((object) => {
                    const activeCamera = project?.activeCameraId === object.id
                    return (
                      <DirectorSceneTreeObjectRow
                        key={object.id}
                        activeCamera={activeCamera}
                        canDelete={object.kind !== 'camera' || cameraCount > 1}
                        object={object}
                        selected={
                          selectedObjectId === object.id ||
                          (Boolean(selectedCrowdId) && object.crowdId === selectedCrowdId)
                        }
                      />
                    )
                  })}
                </div>
              ) : null}
            </section>
          )
        })}
      </div>
    </aside>
  )
}
