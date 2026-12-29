import { useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { Check } from 'lucide-react'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { cn } from '@opengencanvas/ui/lib/utils'
import { Input } from '@/components/ui/beui/input'
import { AdminField } from '@/pages/admin/components/form-fields'
import {
  EditorBody,
  EditorCancel,
  EditorDialog,
  EditorFooter,
} from '@/pages/admin/components/editor-dialog'
import { modelFlow as flow } from '@/i18n/messages/model-flow'
import { relayMessages as msg } from '@/i18n/messages/relay-plugins'
import { useRelayCatalog } from '../../hooks/use-relay-catalog'
import type { RelayPlugin, RelayResult } from '../../services/relay-plugins'
import { RelayIcon } from './relay-icon'
import type { Connection } from '../../types'

type Props = {
  actor: string
  connections: Connection[]
  close: () => void
  view: (id: string) => void
  install: (plugin: RelayPlugin, apiKey: string, publish: boolean) => Promise<RelayResult>
}

export function RelayPlugins({ actor, connections, close, view, install }: Props) {
  const catalog = useRelayCatalog(actor)
  const [choice, select] = useState<RelayPlugin>()
  const selected = choice ?? catalog.data?.plugins.find((p) => p.builtin && p.recommended)
  const [key, setKey] = useState('')
  const [publish, setPublish] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<RelayResult>()
  const lock = useRef(false)
  const duplicate =
    selected && connections.find((c) => c.name === selected.name || c.baseUrl === selected.baseUrl)
  const list = !!catalog.data?.canPublish && publish
  const ready = selected && !duplicate && key.trim() && !busy && !result
  async function submit() {
    if (!selected || !ready || lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const saved = await install(selected, key, list)
      setKey('')
      setResult(saved)
    } catch (cause) {
      setError(cause instanceof APIError ? (msg.errors[cause.code] ?? msg.failed) : msg.uncertain)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  if (result && selected) return <RelaySummary plugin={selected} result={result} view={view} />
  return (
    <EditorDialog title={msg.title} size="md" dirty={!!key} busy={busy} close={close}>
      <form
        className="flex min-h-0 flex-1 flex-col"
        method="post"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <EditorBody className="grid gap-4 text-xs">
          {catalog.isPending && <p role="status">{msg.loading}</p>}
          {catalog.isError && (
            <div role="alert">
              {msg.loadFailed}{' '}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void catalog.refetch()}
              >
                {msg.reload}
              </Button>
            </div>
          )}
          {catalog.data && (
            <fieldset disabled={busy} className="grid min-w-0 grid-cols-2 gap-2">
              <legend className="mb-2 font-medium text-soft">{msg.choose}</legend>
              {catalog.data.plugins.map((p) => (
                <label
                  key={p.id}
                  className={cn(
                    'rounded-admin-field relative flex min-w-0 cursor-pointer items-center gap-2.5 border px-3 py-2.5 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring max-[480px]:flex-col max-[480px]:items-start max-[480px]:gap-1.5 max-[480px]:px-2.5',
                    p.id === selected?.id
                      ? 'bg-admin-tint border-ring'
                      : 'border-input hover:bg-muted',
                  )}
                >
                  <input
                    className="sr-only"
                    type="radio"
                    name="plugin"
                    value={p.id}
                    checked={p.id === selected?.id}
                    onChange={() => {
                      setKey('')
                      setError('')
                      select(p)
                    }}
                  />
                  <RelayIcon plugin={p} name={p.name} className="min-[481px]:size-8" />
                  <span className="min-w-0 wrap-anywhere">
                    <span className="flex flex-wrap items-center gap-x-1.5 pr-4">
                      <span className="font-semibold">{p.name}</span>
                      {p.recommended && (
                        <span className="text-admin-emphasis font-medium">{msg.recommended}</span>
                      )}
                    </span>
                    <span className="mt-1 block text-muted-foreground">
                      {!p.builtin && msg.local + ' · '}
                      {[...new Set(p.models.map((m) => flow.kinds[m.kind]))].join(' · ')}
                    </span>
                  </span>
                  {p.id === selected?.id && (
                    <Check
                      className="text-admin-emphasis absolute top-2.5 right-2 size-4"
                      aria-hidden
                    />
                  )}
                </label>
              ))}
            </fieldset>
          )}
          {selected && (
            <div key={selected.id} className="grid min-w-0 gap-3">
              <div className="grid gap-1 text-muted-foreground">
                <p>{msg.endpoint}</p>
                <code dir="ltr" className="break-all text-foreground">
                  {selected.baseUrl}
                </code>
              </div>
              {duplicate ? (
                <p role="status">{msg.duplicate}</p>
              ) : (
                <>
                  <AdminField className="mb-0">
                    {msg.apiKey(selected.name)}
                    <Input
                      type="password"
                      required
                      maxLength={4096}
                      autoComplete="new-password"
                      disabled={busy}
                      value={key}
                      placeholder={msg.placeholder}
                      onChange={(e) => {
                        setKey(e.target.value)
                        setError('')
                      }}
                    />
                  </AdminField>
                  <details>
                    <summary className="text-admin-emphasis cursor-pointer font-medium">
                      {msg.presets(selected.models.length)}
                    </summary>
                    <ModelRows models={selected.models} />
                  </details>
                  <p className="leading-5 text-muted-foreground">
                    {selected.recommended ? msg.autoDetect : msg.directory}
                  </p>
                  {catalog.data?.canPublish && (
                    <Checkbox
                      label={msg.publish}
                      checked={publish}
                      disabled={busy}
                      onCheckedChange={(v) => setPublish(v === true)}
                    />
                  )}
                  <div className="leading-5 text-muted-foreground">
                    {list ? (
                      <>
                        <p>{msg.rate}</p>
                        <p className="text-foreground">{msg.shared}</p>
                      </>
                    ) : (
                      msg.manual
                    )}
                  </div>
                </>
              )}
            </div>
          )}
          <FormError>{error}</FormError>
        </EditorBody>
        <EditorFooter>
          <EditorCancel disabled={busy} />
          {duplicate ? (
            <PrimaryButton type="button" onClick={() => view(duplicate.id)}>
              {msg.view}
            </PrimaryButton>
          ) : (
            <PrimaryButton type="submit" disabled={!ready}>
              {busy ? msg.checking : list ? msg.submitAndPublish : msg.submit}
            </PrimaryButton>
          )}
        </EditorFooter>
      </form>
    </EditorDialog>
  )
}

function ModelRows({ models }: { models: RelayPlugin['models'] }) {
  if (models.length <= 10) return <ModelList models={models} />
  return (
    <div className="mt-2 divide-y divide-line">
      {(['image', 'video', 'audio', 'chat'] as const).map((kind) => {
        const group = models.filter((m) => m.kind === kind)
        return (
          group.length > 0 && (
            <details key={kind} className="py-2">
              <summary className="cursor-pointer font-medium">
                {flow.kinds[kind]} · {group.length}
              </summary>
              <ModelList models={group} />
            </details>
          )
        )
      })}
    </div>
  )
}

function ModelList({ models }: { models: RelayPlugin['models'] }) {
  return (
    <ul className="mt-2 divide-y divide-line text-xs">
      {models.map((m) => (
        <li key={m.id} className="flex items-start justify-between gap-3 py-2">
          <span className="min-w-0 wrap-anywhere">
            {m.name}
            <span className="ml-2 text-muted-foreground">{flow.kinds[m.kind]}</span>
          </span>
          <code className="max-w-1/2 text-right break-all text-muted-foreground">
            {m.directoryIds?.join(' / ') ?? m.id}
          </code>
        </li>
      ))}
    </ul>
  )
}

function RelaySummary({
  plugin,
  result,
  view,
}: {
  plugin: RelayPlugin
  result: RelayResult
  view: Props['view']
}) {
  const done = () => view(result.connectionId)
  return (
    <EditorDialog
      size="md"
      title={msg.complete(plugin.name, result.installed.length)}
      busy={false}
      dirty={false}
      close={done}
    >
      <EditorBody className="text-xs">
        <p className="flex items-center gap-2 leading-5">
          <RelayIcon plugin={plugin} name={plugin.name} className="size-6" />
          {result.published ? msg.available : msg.manual}
        </p>
        <ModelRows models={plugin.models.filter((m) => result.installed.includes(m.id))} />
        {!!result.skipped.length && (
          <details className="mt-3 text-muted-foreground">
            <summary className="cursor-pointer">{msg.skipped(result.skipped.length)}</summary>
            <ModelRows models={plugin.models.filter((m) => result.skipped.includes(m.id))} />
          </details>
        )}
        {!!result.unsupported && (
          <p className="mt-3 leading-5 text-muted-foreground">
            {msg.unsupported(result.unsupported)}
          </p>
        )}
      </EditorBody>
      <EditorFooter>
        {!result.published && (
          <Link className="text-admin-emphasis text-xs" to="/credit-prices">
            {flow.retail}
          </Link>
        )}
        <PrimaryButton type="button" onClick={done}>
          {msg.view}
        </PrimaryButton>
      </EditorFooter>
    </EditorDialog>
  )
}
