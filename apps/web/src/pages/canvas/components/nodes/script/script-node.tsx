import {
  ScriptIcon as ScrollText,
  StoryboardIcon as Film,
  ImageIcon as Image,
  TextIcon as Type,
  VideoIcon as Video,
} from '@opengencanvas/ui/components/icons/product-icons'
import { RefreshCw, Download, Maximize2, MoreHorizontal } from 'lucide-react'
import { memo, lazy, Suspense, useEffect, useState } from 'react'
import { useStore } from 'zustand'
import { NodeToolbar, Position, useReactFlow } from '@xyflow/react'
import { CanvasNodeShell } from '@/pages/canvas/components/canvas-node-shell'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import { defineNodeView, type NodeViewProps } from '@/pages/canvas/components/nodes/registry'
import { scriptPolicy } from '@/pages/canvas/editor/nodes/script'
import { useScriptNode } from '@/pages/canvas/hooks/use-script-node'
import { CanvasScriptTable } from './canvas-table'
import { ScriptGenerationPanel, ScriptTaskStatus } from './generation-panel'

const Workspace = lazy(() => import('./workspace'))
const ShotWorkspace = lazy(() => import('./shot-workspace'))
const ScriptNode = memo(function ScriptNode(props: NodeViewProps) {
  const c = useScriptNode(props.node)
  const { writable, setPanel } = c
  const single = useStore(c.editor.session, (s) => s.selectedId === props.node.id)
  const [editing, setEditing] = useState(false)
  const [emptyMenu, setEmptyMenu] = useState(false)
  const [shot, setShot] = useState<string | null>(null)
  const flow = useReactFlow()
  const [viewport, setViewport] = useState<ReturnType<typeof flow.getViewport> | null>(null)
  const selected = props.selected && single
  const choosing = c.panel === 'image' || c.panel === 'video'
  const generatorOpen = !!c.panel && c.panel !== 'assets'
  const hasContent = c.doc.shots.some((s) => s.description.trim())
  const openGenerator = () => {
    c.openPanel('image')
  }
  useEffect(() => {
    if (!selected || !writable) setPanel(null)
    else if (!hasContent && !editing) setPanel((panel) => panel ?? 'script')
  }, [selected, writable, hasContent, editing, setPanel])
  useEffect(() => {
    if (generatorOpen && !viewport) {
      setViewport(flow.getViewport())
      const size = scriptPolicy.size(c.node, c.catalog)
      const zoom = flow.getZoom()
      void flow.fitBounds(
        {
          ...c.node.position,
          y: c.node.position.y - 48 / zoom,
          width: size.width,
          height: size.height + (c.panel === 'script' ? 388 : 328) / zoom,
        },
        { padding: 0.12, duration: 0 },
      )
      return
    }
    if (generatorOpen || !viewport) return
    if (c.createdGroupId) {
      const id = c.createdGroupId
      requestAnimationFrame(
        () => void flow.fitView({ nodes: [{ id }], padding: 0.18, maxZoom: 1, duration: 0 }),
      )
    } else void flow.setViewport(viewport, { duration: 0 })
    setViewport(null)
  }, [generatorOpen, viewport, flow, c.createdGroupId, c.node, c.catalog, c.panel])
  useEffect(() => {
    if (!choosing) return
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (
        (event.target as HTMLElement | null)?.closest(
          '[role="dialog"], [role="listbox"], [role="menu"]',
        )
      )
        return
      setPanel(null)
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [choosing, setPanel])
  return (
    <CanvasNodeShell {...props}>
      <NodeToolbar
        isVisible={selected && hasContent && !choosing}
        position={Position.Top}
        offset={12}
      >
        <section
          aria-label="脚本操作"
          data-canvas-controls
          className="nodrag nopan nowheel flex max-w-[calc(100vw-24px)] items-center gap-1 rounded-xl border border-line bg-surface p-1 text-sm shadow-panel"
        >
          <Button
            size="sm"
            variant="ghost"
            disabled={c.locked || !!c.doc.draft}
            onClick={() => c.openPanel('script')}
          >
            <RefreshCw className="size-3.5" />
            重新生成
          </Button>
          <Button size="sm" variant="secondary" disabled={c.locked} onClick={openGenerator}>
            <Film className="size-3.5" />
            生成分镜
          </Button>
          <IconButton aria-label="下载脚本 CSV" onClick={c.download}>
            <Download />
          </IconButton>
          <Popover.Root>
            <Popover.Trigger asChild>
              <IconButton aria-label="更多脚本操作">
                <MoreHorizontal />
              </IconButton>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                className="z-[1400] w-48 rounded-[var(--radius-dialog)] border border-border bg-popover p-2 shadow-panel"
                sideOffset={6}
              >
                <Button
                  size="sm"
                  variant="ghost"
                  className="w-full justify-start"
                  onClick={() => c.setWorkspace('assets')}
                >
                  角色、场景与道具
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="w-full justify-start"
                  onClick={() => c.setWorkspace('prompts')}
                >
                  合成提示词
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="w-full justify-start"
                  disabled={c.locked}
                  onClick={() => c.openPanel('video')}
                >
                  创建直接视频组
                </Button>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </section>
      </NodeToolbar>
      <div
        className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl bg-panel text-sm"
        onDoubleClick={(e) => {
          if (
            !(e.target as HTMLElement).closest(
              '[data-script-text-cell],input,textarea,button,select',
            )
          )
            c.setWorkspace('shots')
        }}
      >
        {(hasContent || editing) && (
          <header className="nodrag nopan flex min-h-10 shrink-0 items-center justify-end border-b border-line px-2">
            <div className="flex shrink-0 items-center gap-1">
              <Select
                value={c.view}
                onValueChange={(value) => c.setView(value as 'script' | 'creative')}
                disabled={!c.writable}
              >
                <SelectTrigger aria-label="脚本视图" className="h-8 border-0 bg-transparent px-2">
                  {c.view === 'creative' ? '创意视图' : '脚本视图'}
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="script">脚本视图</SelectItem>
                  <SelectItem value="creative">创意视图</SelectItem>
                </SelectContent>
              </Select>
              <IconButton aria-label="全屏编辑脚本" onClick={() => c.setWorkspace('shots')}>
                <Maximize2 />
              </IconButton>
            </div>
          </header>
        )}
        {hasContent || editing ? (
          <CanvasScriptTable
            getDocument={() => c.editor.read().nodes.find((n) => n.id === c.node.id)?.data.script}
            doc={c.doc}
            rows={c.visibleShots}
            hiddenColumns={c.tableView.hiddenColumns}
            nodes={c.nodes}
            sourceId={c.node.id}
            media={c.node.data.scriptAssets}
            view={c.view}
            selectedIds={c.shotIds}
            onSelection={choosing ? c.setShotIds : undefined}
            disabled={c.locked}
            onChange={c.update}
            onShot={setShot}
            onAsset={() => c.setWorkspace('assets')}
          />
        ) : (
          <div className="nodrag nopan grid min-h-0 flex-1 place-items-center text-muted-foreground">
            <Popover.Root open={emptyMenu} onOpenChange={setEmptyMenu}>
              <Popover.Trigger asChild>
                <IconButton
                  aria-label="脚本操作"
                  className="size-16 text-muted-foreground [&_svg]:size-12"
                  disabled={c.locked}
                  onClick={() => c.editor.commands.select(c.node.id)}
                >
                  <ScrollText strokeWidth={1.25} />
                </IconButton>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  aria-label="脚本创建方式"
                  sideOffset={8}
                  className="z-[1400] w-44 rounded-[var(--radius-dialog)] border border-border bg-popover p-2 shadow-panel"
                >
                  <Button
                    size="sm"
                    variant="ghost"
                    className="w-full justify-start"
                    disabled={c.locked}
                    onClick={() => {
                      setEmptyMenu(false)
                      c.editor.commands.select(c.node.id)
                      c.openPanel('script')
                    }}
                  >
                    <ScrollText className="size-3.5" />
                    编写脚本
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="w-full justify-start"
                    disabled={c.locked}
                    onClick={() => {
                      setEmptyMenu(false)
                      c.createTemplate('story')
                    }}
                  >
                    <Type className="size-3.5" />
                    故事生成脚本
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="w-full justify-start"
                    disabled={c.locked}
                    onClick={() => {
                      setEmptyMenu(false)
                      c.createTemplate('video')
                    }}
                  >
                    <Video className="size-3.5" />
                    视频生成脚本
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="w-full justify-start"
                    disabled={c.locked}
                    onClick={() => {
                      setEmptyMenu(false)
                      c.createTemplate('character')
                    }}
                  >
                    <Image className="size-3.5" />
                    角色生成脚本
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="w-full justify-start"
                    disabled={c.locked}
                    onClick={() => {
                      setEmptyMenu(false)
                      setEditing(true)
                      setPanel(null)
                    }}
                  >
                    手动编写
                  </Button>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          </div>
        )}
        {!c.panel && c.doc.draft && (
          <div className="nodrag nopan border-t border-line px-3 py-2">
            <ScriptTaskStatus controller={c} />
          </div>
        )}
        {!c.panel && (c.error || c.notice) && (
          <p
            role={c.error ? 'alert' : 'status'}
            className="nodrag nopan border-t border-line px-3 py-2 text-muted-foreground"
          >
            {c.error || c.notice}
          </p>
        )}
      </div>
      <NodeToolbar
        isVisible={selected && !!c.panel && c.panel !== 'assets'}
        position={Position.Bottom}
        offset={12}
      >
        <ScriptGenerationPanel controller={c} />
      </NodeToolbar>
      {(c.workspace || shot) && (
        <Suspense
          fallback={
            <span role="status" className="sr-only">
              加载脚本工作区
            </span>
          }
        >
          {c.workspace && <Workspace controller={c} onShot={setShot} />}{' '}
          {shot && (
            <ShotWorkspace
              controller={c}
              shotId={shot}
              onChangeShot={setShot}
              onClose={() => setShot(null)}
            />
          )}
        </Suspense>
      )}
    </CanvasNodeShell>
  )
})
export const scriptDefinition = defineNodeView(scriptPolicy, {
  label: '脚本',
  Icon: ScrollText,
  Component: ScriptNode,
})
