import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useBlocker } from '@tanstack/react-router'
import { ShoppingBag } from 'lucide-react'
import type { ImageAsset } from '@openmera/client/types/image-generation'
import { useImageToolReferences } from '@/lib/media/hooks/use-image-tool-references'
import { marketingToolMessages as copy } from '@/i18n/messages/marketing-tools'
import { mediaWorkspaceMessages } from '@/i18n/messages/media-workspace'
import { CatalogBackLink } from '@/pages/tools/catalog'
import {
  marketingPrompt,
  readMarketingPrompt,
  type MarketingPreset,
} from '../utils/marketing-presets'
import { ChoiceChip } from './drama-options'
import { StudioImageControls } from './studio-image-controls'
import { StudioMaterial, MaterialErrors } from './studio-material'

export function MarketingPresetForm({
  preset,
  userId,
  scopeId,
  writable,
  onBusy,
}: {
  preset: MarketingPreset
  userId: string
  scopeId: string
  writable: boolean
  onBusy: (busy: boolean) => void
}) {
  const tool = copy.presets[preset]
  const [choice, setChoice] = useState<string>(tool.choices[0])
  const [brief, setBrief] = useState('')
  const product = useImageToolReferences(scopeId, 1)
  const reference = useImageToolReferences(scopeId, 1)
  const [sending, setSending] = useState(false)
  const busy = sending || product.uploading || reference.uploading
  useEffect(() => onBusy(busy), [busy, onBusy])
  const disabled = busy || !writable
  const images = useMemo(
    () => [...product.assets, ...reference.assets],
    [product.assets, reference.assets],
  )
  const ready = !!product.assets.length
  const prompt = ready ? marketingPrompt(preset, choice, brief, !!reference.assets.length) : ''
  useBlocker({
    shouldBlockFn: () => busy,
    enableBeforeUnload: busy || !!(brief || images.length || choice !== tool.choices[0]),
  })
  function adopt(value: string) {
    const restored = readMarketingPrompt(preset, value)
    setChoice(restored.choice)
    setBrief(restored.brief)
  }
  function reuse(prompt: string, refs: ImageAsset[]) {
    adopt(prompt)
    product.replace(refs.slice(0, 1))
    reference.replace(refs.slice(1, 2))
  }
  const controls = {
    scopeId,
    userId,
    writable,
    images,
    prompt,
    onPrompt: adopt,
    locked:
      product.uploading ||
      reference.uploading ||
      !!(product.failed.length || reference.failed.length),
    onBusy: setSending,
  }
  const material = { scopeId, userId, disabled }
  function form(submit: ReactNode, params: ReactNode) {
    return (
      <>
        <div className="flex flex-wrap gap-3">
          <StudioMaterial
            {...material}
            refs={product}
            label={copy.product}
            icon={<ShoppingBag className="size-3.5" />}
          />
          <StudioMaterial {...material} refs={reference} label={copy.scene} />
          <textarea
            aria-label={tool.field}
            disabled={disabled}
            className="min-h-28 min-w-0 basis-full resize-y rounded-[var(--radius-content)] bg-tool-fill p-3 leading-6 placeholder:text-placeholder focus-visible:ring-1 focus-visible:ring-selection focus-visible:outline-none sm:flex-1"
            value={brief}
            placeholder={tool.placeholder}
            maxLength={7700}
            onChange={(event) => setBrief(event.target.value)}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ChoiceChip
            label={tool.label}
            value={choice}
            values={[...tool.choices]}
            disabled={disabled}
            onChange={setChoice}
          />
          {params}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3">
          {(!writable || !ready) && (
            <span className="text-muted-foreground">
              {writable ? copy.guide : mediaWorkspaceMessages.readOnly}
            </span>
          )}
          {submit}
        </div>
      </>
    )
  }
  return (
    <div className="mx-auto grid w-full max-w-[1010px] min-w-0 gap-4 text-sm">
      <header className="flex flex-wrap items-center gap-2">
        <CatalogBackLink scopeId={scopeId} fallback={copy.category} />
        <h1 className="mr-auto font-medium">{tool.title}</h1>
        <Link
          className="inline-flex min-h-8 items-center rounded-lg px-2 text-soft hover:bg-nav-active"
          to="/marketing-studio"
          search={{ scopeId }}
        >
          {copy.studio}
        </Link>
        <Link
          className="inline-flex min-h-8 items-center rounded-lg px-2 text-soft hover:bg-nav-active"
          to="/tools/image-generator"
          search={{ scopeId }}
        >
          {copy.images}
        </Link>
      </header>
      <section className="grid min-w-0 gap-4 rounded-[var(--radius-composer)] bg-card p-4">
        <StudioImageControls
          {...controls}
          onReuse={(v) => reuse(v.task.prompt, v.references)}
          onReference={(asset) => reference.replace([asset])}
        >
          {form}
        </StudioImageControls>
        <MaterialErrors refs={product} disabled={disabled} />
        <MaterialErrors refs={reference} disabled={disabled} />
      </section>
    </div>
  )
}
