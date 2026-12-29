import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useContext, useRef, useState } from 'react'
import { History, X } from 'lucide-react'
import { useReactFlow } from '@xyflow/react'
import { useStore } from 'zustand'
import { ImageGenerationContext } from '@/pages/canvas/components/nodes/image/execution-context'
import { GenerationHistoryCard } from '@/pages/canvas/components/nodes/image/history-card'
import { GenerationHistoryDetail } from '@/pages/canvas/components/nodes/image/history-detail'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import { useImageTasks } from '@/pages/canvas/hooks/use-canvas-image-data'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Tabs, TabsList, TabsTrigger } from '@opengencanvas/ui/components/ui/beui/tabs'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import type { ImageTask } from '@opengencanvas/client/types/image-generation'
import type { MediaKind } from '@/types/media'

const kinds = { all: '全部', image: '图片', video: '视频', audio: '音频' } as const

export function ImageGenerationHistory() {
  const store = useCanvasEditor()
  const tasks = useImageTasks(store)
  const writable = useStore(store.session, (s) => s.writable)
  const flow = useReactFlow()
  const generation = useContext(ImageGenerationContext)
  const persistence = useContext(PersistenceContext)
  const [open, setOpen] = useState(false)
  const [project, setProject] = useState('current')
  const [kind, setKind] = useState<MediaKind | 'all'>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const detailTrigger = useRef<HTMLButtonElement | null>(null)
  const canvasId = persistence?.controller.canvasId
  const rows = Object.values(tasks)
    .filter((task) => project === 'all' || !canvasId || task.canvasId === canvasId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const filtered = rows.filter((task) => kind === 'all' || (task.kind ?? 'image') === kind)
  const days = new Map<string, ImageTask[]>()
  for (const task of filtered) {
    const day = new Date(task.createdAt).toLocaleDateString('sv-SE')
    const items = days.get(day) ?? []
    items.push(task)
    days.set(day, items)
  }
  const selected = selectedId ? tasks[selectedId] : undefined

  async function restore(task: ImageTask) {
    if (!writable || busy || !persistence) return
    setBusy(true)
    setError('')
    try {
      await persistence.controller.beforeOperation()
      if (!store.read().writable) throw new Error('画布尚不可编辑')
      store.images.restoreTask(
        task,
        flow.screenToFlowPosition({
          x: window.innerWidth / 2 - 240,
          y: Math.max(90, (window.innerHeight - 540) / 2),
        }),
      )
      await persistence.controller.flush()
      setSelectedId(null)
      setOpen(false)
    } catch (cause) {
      await persistence.controller.rejectExternalWrite(cause)
      setError(cause instanceof Error ? cause.message : '插入失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (busy) return
        setOpen(next)
        setSelectedId(null)
        setError('')
        if (next) generation?.refresh()
      }}
    >
      <Dialog.Trigger asChild>
        <IconButton
          aria-label="生成记录"
          title="生成记录"
          className="size-8 rounded-[var(--radius-control)]"
        >
          <History size={14} />
        </IconButton>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-3 inset-y-4 z-[81] flex overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-inset text-foreground sm:inset-x-[4vw]"
        >
          <aside className="flex w-14 shrink-0 flex-col border-r border-border p-2 sm:w-48 sm:p-3">
            <Dialog.Title className="px-2 py-3 font-medium text-muted-foreground max-sm:sr-only">
              资产库
            </Dialog.Title>
            <div className="mt-2 flex min-h-10 items-center gap-2 rounded-xl bg-contrast/[0.07] p-2 sm:mt-4">
              <History aria-hidden className="size-3.5 shrink-0" />
              <span className="max-sm:sr-only">生成历史</span>
            </div>
          </aside>
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex shrink-0 items-center justify-between gap-2 px-4 pt-4 sm:px-6">
              <Tabs value={project} onValueChange={setProject} variant="underline">
                <TabsList aria-label="项目范围" className="border-0">
                  <TabsTrigger value="current" className="px-1" indicatorClassName="hidden">
                    本项目
                  </TabsTrigger>
                  <TabsTrigger value="all" className="px-3" indicatorClassName="hidden">
                    全部项目
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <Dialog.Close asChild>
                <IconButton aria-label="关闭生成记录" disabled={busy} className="size-8">
                  <X />
                </IconButton>
              </Dialog.Close>
            </header>
            <div className="px-4 pt-4 sm:px-6">
              <Tabs
                value={kind}
                onValueChange={(value) => setKind(value as typeof kind)}
                className="[&_[data-tabs-label]]:text-foreground"
              >
                <TabsList
                  aria-label="资产类型"
                  className="max-w-full gap-1 overflow-x-auto bg-transparent p-0"
                >
                  {Object.entries(kinds).map(([value, label]) => (
                    <TabsTrigger
                      key={value}
                      value={value}
                      className="min-h-8 px-3"
                      indicatorClassName="bg-contrast/[0.08]"
                    >
                      {label}
                      <span className="ml-1 text-muted-foreground tabular-nums">
                        {
                          rows.filter((task) => value === 'all' || (task.kind ?? 'image') === value)
                            .length
                        }
                      </span>
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
              <FormError>{error}</FormError>
              {generation?.error && (
                <Alert className="mb-4 flex items-center gap-2">
                  {generation.error}
                  <Button variant="ghost" size="sm" onClick={() => generation.refresh()}>
                    重试
                  </Button>
                </Alert>
              )}
              {!filtered.length && (
                <div className="grid h-full min-h-40 place-items-center text-muted-foreground">
                  <History aria-label="暂无生成记录" className="size-12" />
                </div>
              )}
              {[...days].map(([date, items]) => (
                <section key={date} aria-label={date} className="mb-7">
                  <h3 className="mb-3 text-sm font-normal text-muted-foreground">{date}</h3>
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(128px,180px))] gap-4">
                    {items.map((task) => (
                      <GenerationHistoryCard
                        key={task.id}
                        task={task}
                        writable={writable && !!persistence}
                        busy={busy}
                        onOpen={(event) => {
                          detailTrigger.current = event.currentTarget
                          setSelectedId(task.id)
                        }}
                        onRestore={() => void restore(task)}
                      />
                    ))}
                  </div>
                </section>
              ))}
            </div>
          </div>
          <GenerationHistoryDetail
            task={selected}
            tasks={filtered}
            writable={writable && !!persistence}
            busy={busy}
            onSelect={setSelectedId}
            onRestore={restore}
            onReturnFocus={() =>
              detailTrigger.current?.isConnected && detailTrigger.current.focus()
            }
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
