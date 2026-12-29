import { cn } from '@opengencanvas/ui/lib/utils'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { useRef, useState } from 'react'
import {
  Circle,
  Plus,
  Star,
  Triangle,
  History,
  Images,
  Minus,
  PersonStanding,
  Shapes,
  Square,
} from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tabs, TabsList, TabsTrigger } from '@opengencanvas/ui/components/ui/beui/tabs'
import { Textarea } from '@/pages/canvas/components/nodes/image/studio/ui'
import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { EditorImageHistory } from '@/pages/canvas/components/nodes/image/studio/media/history'
import type { EditorSession } from '../use-editor-session'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import { PoseDialog } from './pose-dialog'

const tools = [
  ['assets', Images, 'canvasImages'],
  ['history', History, 'history'],
  ['shapes', Shapes, 'shapes'],
  ['pose', PersonStanding, 'pose'],
] as const

export function SourceTools({
  sources,
  options,
  uploadMedia,
}: Pick<EditorSession, 'sources' | 'options'> & {
  uploadMedia: EditorSession['images']['uploadMedia']
}) {
  const toast = useNotifications()
  const { t } = useI18n()
  const [panel, setPanel] = useState<(typeof tools)[number][0] | null>(null)
  const [tab, setTab] = useState('all')
  const [svg, setSvg] = useState('')
  const [addingSvg, setAddingSvg] = useState(false)
  const [customShapes, setCustomShapes] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const rail = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const importImage = async (url: string) => {
    setBusy(true)
    try {
      await sources.addImageFromUrl(url)
    } catch {
      toast.error(t('canvas.imageEditor.loadError'))
    } finally {
      setBusy(false)
    }
  }
  const images = tab === 'all' ? sources.canvasImages : sources.linkedImages
  const addSvg = () => {
    const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
    if (root.localName !== 'svg' || root.namespaceURI !== 'http://www.w3.org/2000/svg') {
      toast.error(t('canvas.imageEditor.invalidSvg'))
      return
    }
    // 始终以图片形式消费 SVG，保留矢量源供保存和再次编辑。
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    setCustomShapes((previous) => [...previous, url])
    setSvg('')
    setAddingSvg(false)
  }
  return (
    <Popover.Root
      open={panel !== null && panel !== 'pose'}
      onOpenChange={(next) => {
        if (!next) setPanel(null)
      }}
    >
      <Popover.Anchor asChild>
        <div
          ref={rail}
          data-pan-ignore="true"
          className="absolute inset-y-0 left-2 z-40 my-auto h-fit sm:left-6"
        >
          <div className="flex flex-col gap-1 rounded-full border border-[var(--color-line)] bg-[var(--color-popover)] p-1">
            {tools.map(([key, Icon, label]) => (
              <Button
                key={key}
                variant="ghost"
                size="icon"
                className="rounded-full text-[var(--color-foreground)] hover:text-foreground aria-expanded:bg-foreground aria-expanded:text-background"
                title={t(`canvas.imageEditor.${label}`)}
                aria-label={t(`canvas.imageEditor.${label}`)}
                aria-expanded={panel === key}
                onClick={(event) => {
                  trigger.current = event.currentTarget
                  options.handleToolSelect('selection')
                  setPanel(panel === key ? null : key)
                  if (key === 'assets') setTab('all')
                }}
              >
                <Icon size={14} />
              </Button>
            ))}
          </div>
        </div>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          side="right"
          sideOffset={8}
          collisionPadding={8}
          aria-label={t(
            'canvas.imageEditor.' + (tools.find(([key]) => key === panel)?.[2] ?? 'canvasImages'),
          )}
          onInteractOutside={(event) => {
            if (event.target instanceof Node && rail.current?.contains(event.target))
              event.preventDefault()
          }}
          onEscapeKeyDown={() => trigger.current?.focus()}
          className={cn(
            'z-[145] max-h-[70dvh] w-[min(388px,calc(100vw-5rem))] overflow-y-auto rounded-dialog border border-line bg-popover p-3 text-popover-foreground shadow-panel',
            panel === 'shapes' ? 'max-w-[199px]' : 'h-[420px]',
          )}
        >
          {panel === 'assets' && (
            <>
              <Tabs variant="underline" value={tab} onValueChange={setTab}>
                <TabsList>
                  <TabsTrigger value="all">{t('canvas.imageEditor.canvasImages')}</TabsTrigger>
                  <TabsTrigger value="linked">{t('canvas.imageEditor.linkedImages')}</TabsTrigger>
                </TabsList>
              </Tabs>
              {images.length ? (
                <div className="mt-3 grid grid-cols-3 gap-1">
                  {images.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      disabled={busy}
                      onClick={() => void importImage(item.thumb)}
                      className="aspect-square overflow-hidden rounded-control hover:opacity-80"
                    >
                      <img
                        src={item.thumb}
                        alt={item.title || t('canvas.imageEditor.canvasImages')}
                        className="size-full object-cover"
                      />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="py-12 text-center text-sm text-muted-foreground">
                  {t('canvas.imageEditor.emptyImages')}
                </p>
              )}
            </>
          )}
          {panel === 'history' && <EditorImageHistory onPick={importImage} />}
          {panel === 'shapes' && (
            <div className="space-y-3">
              <h3 className="text-sm font-semibold">{t('canvas.imageEditor.shapes')}</h3>
              <div className="flex gap-2">
                {(
                  [
                    ['rect', Square, 'rectangle'],
                    ['circle', Circle, 'circle'],
                    ['line', Minus, 'line'],
                  ] as const
                ).map(([kind, Icon, label]) => (
                  <Button
                    key={kind}
                    variant="ghost"
                    size="icon"
                    title={t(`canvas.imageEditor.${label}`)}
                    aria-label={t(`canvas.imageEditor.${label}`)}
                    onClick={() => options.insertShape(kind)}
                  >
                    <Icon size={14} />
                  </Button>
                ))}
              </div>
              <h3 className="text-sm font-semibold">{t('canvas.imageEditor.svgShapes')}</h3>
              {addingSvg && (
                <div className="space-y-2">
                  <Textarea
                    aria-label={t('canvas.imageEditor.svgShapes')}
                    placeholder="<svg …>"
                    value={svg}
                    onChange={(event) => setSvg(event.target.value)}
                  />
                  {svg.includes('</svg>') && (
                    <img
                      alt={t('canvas.imageEditor.previewShape')}
                      className="h-16 w-full object-contain"
                      src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`}
                    />
                  )}
                  <div className="flex gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setSvg('')
                        setAddingSvg(false)
                      }}
                    >
                      {t('canvas.imageEditor.cancel')}
                    </Button>
                    <Button size="sm" disabled={!svg.trim()} onClick={addSvg}>
                      {t('canvas.imageEditor.addShape')}
                    </Button>
                  </div>
                </div>
              )}
              <div className="grid grid-cols-3 gap-1">
                {!addingSvg && (
                  <Button
                    variant="outline"
                    size="icon"
                    title={t('canvas.imageEditor.addShape')}
                    aria-label={t('canvas.imageEditor.addShape')}
                    onClick={() => setAddingSvg(true)}
                  >
                    <Plus size={14} />
                  </Button>
                )}
                {(
                  [
                    ['star', Star],
                    ['triangle', Triangle],
                    ['circle', Circle],
                  ] as const
                ).map(([kind, Icon]) => (
                  <Button
                    key={kind}
                    variant="ghost"
                    size="icon"
                    aria-label={`SVG · ${t(`canvas.imageEditor.${kind}`)}`}
                    onClick={() => options.insertShape(kind)}
                  >
                    <Icon size={14} className="fill-current" />
                  </Button>
                ))}
                {customShapes.map((url, index) => (
                  <Button
                    key={index}
                    variant="ghost"
                    size="icon"
                    disabled={busy}
                    onClick={() => void importImage(url)}
                  >
                    <img
                      alt={t('canvas.imageEditor.insert')}
                      className="size-7 object-contain"
                      src={url}
                    />
                  </Button>
                ))}
              </div>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
      {panel === 'pose' && (
        <PoseDialog
          onClose={() => setPanel(null)}
          onInsert={async (file) => sources.addImageFromUrl(await uploadMedia(file))}
        />
      )}
    </Popover.Root>
  )
}
