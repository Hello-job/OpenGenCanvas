import { useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { Connections } from './connections'
import { ArrowUpRight, Download } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { MediaToolDialog } from '@/components/platform/media-tool-dialog'
import { catalogMessages as copy, utilityNames } from '@/i18n/messages/tool-catalog'
import { prepareToolCanvas } from '@/services/api/tool-canvas'
import type { CatalogUtility } from './catalog-entries'
import { TranslationForm } from './video/translation-form'

import { useWritableSpace, type UtilityProps } from './use-writable-space'

const action =
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover'
const secondary =
  'inline-flex min-h-9 items-center justify-center gap-2 rounded-lg border border-line px-3 hover:bg-field'

export default function UtilityDialog({
  utility,
  userId,
  scopeId,
  category,
  onClose,
}: UtilityProps & { utility: CatalogUtility; onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  const props = { scopeId, userId, category }
  return (
    <MediaToolDialog
      title={utilityNames[utility]}
      busy={busy}
      close={onClose}
      returnFocus={() => document.querySelector<HTMLElement>(`[data-catalog-id="${utility}"]`)}
      className="gap-5 p-5 sm:p-6"
    >
      {utility === 'connect' ? (
        <Connections />
      ) : utility === 'render' ? (
        <Render {...props} />
      ) : utility === 'video-translate' ? (
        <TranslationForm {...props} setBusy={setBusy} />
      ) : (
        <Director {...props} busy={busy} setBusy={setBusy} />
      )}
    </MediaToolDialog>
  )
}

function Director({
  userId,
  scopeId,
  busy,
  setBusy,
}: UtilityProps & { busy: boolean; setBusy: (value: boolean) => void }) {
  const access = useWritableSpace({ userId, scopeId })
  const navigate = useNavigate()
  const client = useQueryClient()
  const launch = useRef<ReturnType<typeof prepareToolCanvas>>(undefined)
  const [failure, setFailure] = useState('')
  async function open() {
    if (busy || !access.writable) return
    setFailure('')
    setBusy(true)
    try {
      const { createDefaultDirectorDocument } =
        await import('@/pages/canvas/director/scene/defaults')
      const name = utilityNames.director
      launch.current ??= prepareToolCanvas(
        scopeId,
        name,
        {
          id: crypto.randomUUID(),
          type: 'director',
          schemaVersion: 1,
          name,
          position: { x: 80, y: 100 },
          size: { width: 420, height: 236 },
          zIndex: 0,
          data: { text: '', prompt: '', director: createDefaultDirectorDocument() },
        },
        (n) => n.type === 'director' && !!n.data.director,
      )
      const { canvasId, nodeId } = await launch.current()
      void client.invalidateQueries({ queryKey: ['canvases', userId, scopeId] })
      await navigate({
        to: '/canvas/$canvasId',
        params: { canvasId },
        search: { scene3DDirectorNodeId: nodeId },
      })
    } catch (e) {
      setFailure(e instanceof Error ? e.message : copy.failed)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <img
        src="/skill-covers/mm-director-stage.webp"
        alt=""
        className="max-h-64 w-full rounded-2xl object-cover"
      />
      <p className="leading-6 text-soft">{copy.directorBody}</p>
      <FormError>{access.error || failure}</FormError>
      <div className="flex flex-wrap items-center justify-end gap-3">
        {!busy && (
          <Link className={secondary} to="/canvas" search={{ scopeId }}>
            {copy.recent}
          </Link>
        )}
        <Button disabled={busy || !access.writable} onClick={() => void open()}>
          {busy ? copy.working : copy.newScene}
          <ArrowUpRight className="size-4" />
        </Button>
      </div>
    </>
  )
}

function Render({ scopeId, category }: UtilityProps) {
  return (
    <>
      <p className="text-soft">{copy.renderBody}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {(['blender', 'maya'] as const).map((app) => (
          <div key={app} className="flex flex-col items-start gap-3 rounded-2xl bg-field p-4">
            <h3 className="font-medium">{copy[app]}</h3>
            <p className="flex-1 leading-6 text-soft">
              {app === 'blender' ? copy.blenderHelp : copy.mayaHelp}
            </p>
            <a
              href={`/render-plugins/opengencanvas_${app}.py`}
              download
              className={secondary}
              aria-label={copy[app] + copy.download}
            >
              <Download className="size-4" />
              {copy.download}
            </a>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <a
          href="/render-plugins/README.md"
          download="OpenGenCanvas-3D.md"
          className="underline underline-offset-4"
        >
          {copy.guide}
        </a>
        <Link to="/ai-tools" search={{ scopeId, category, tool: 'studio' }} className={action}>
          {copy.openEditor}
          <ArrowUpRight className="size-4" />
        </Link>
      </div>
    </>
  )
}
