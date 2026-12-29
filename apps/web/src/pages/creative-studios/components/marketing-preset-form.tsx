import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useBlocker } from '@tanstack/react-router'
import { ShoppingBag, UserRound } from 'lucide-react'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import type { VideoAsset } from '@/types/video-tool'
import { CreationDialog } from '@/components/platform/creation-dialog'
import { VideoInput } from '@/components/media/references/video-input'
import { useImageToolReferences } from '@/lib/media/hooks/use-image-tool-references'
import { useVideoInput } from '@/lib/media/hooks/use-video-input'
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
import { StudioVideoControls } from './studio-video-controls'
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
  const photo = preset === 'product-photography'
  const drama = preset === 'commerce-drama'
  const [choice, setChoice] = useState<string>(tool.choices[0])
  const [brief, setBrief] = useState('')
  const [dramaStyle, setDramaStyle] = useState<string>(copy.styles[0])
  const [sellingPoints, setSellingPoints] = useState('')
  const product = useImageToolReferences(scopeId, 1)
  const reference = useImageToolReferences(scopeId, 1)
  const [video, setVideo] = useState<VideoAsset>()
  const [showVideo, setShowVideo] = useState(false)
  const upload = useVideoInput(scopeId, setVideo)
  const [sending, setSending] = useState(false)
  const busy = sending || product.uploading || reference.uploading || upload.busy
  useEffect(() => onBusy(busy), [busy, onBusy])
  const disabled = busy || !writable
  const images = useMemo(
    () => [...product.assets, ...reference.assets],
    [product.assets, reference.assets],
  )
  const ready = !!product.assets.length
  const prompt = ready
    ? marketingPrompt(preset, choice, brief, !!reference.assets.length, {
        dramaStyle,
        sellingPoints,
      })
    : ''
  useBlocker({
    shouldBlockFn: () => busy,
    enableBeforeUnload:
      busy ||
      !!(
        brief ||
        sellingPoints ||
        images.length ||
        video ||
        choice !== tool.choices[0] ||
        dramaStyle !== copy.styles[0]
      ),
  })
  function adopt(value: string) {
    const restored = readMarketingPrompt(preset, value)
    setChoice(restored.choice)
    setBrief(restored.brief)
    setDramaStyle(restored.dramaStyle ?? copy.styles[0])
    setSellingPoints(restored.sellingPoints ?? '')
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
      upload.busy ||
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
          <StudioMaterial
            {...material}
            refs={reference}
            label={drama ? copy.actor : copy.scene}
            icon={drama ? <UserRound className="size-3.5" /> : undefined}
          />
          <textarea
            aria-label={tool.field}
            disabled={disabled}
            className="min-h-28 min-w-0 basis-full resize-y rounded-[var(--radius-content)] bg-tool-fill p-3 leading-6 placeholder:text-placeholder focus-visible:ring-1 focus-visible:ring-selection focus-visible:outline-none sm:flex-1"
            value={brief}
            placeholder={tool.placeholder}
            maxLength={photo ? 7700 : 7400}
            onChange={(event) => setBrief(event.target.value)}
          />
        </div>
        {!photo && (
          <label className="flex flex-wrap items-center gap-2 text-soft">
            {copy.sellingPoints}
            <Input
              className="min-w-32 flex-1"
              disabled={disabled}
              value={sellingPoints}
              onChange={(event) => setSellingPoints(event.target.value)}
              maxLength={300}
              placeholder={copy.sellingPlaceholder}
            />
          </label>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {drama && (
            <ChoiceChip
              label={copy.dramaStyle}
              value={dramaStyle}
              values={[...copy.styles]}
              disabled={disabled}
              onChange={setDramaStyle}
            />
          )}
          <ChoiceChip
            label={tool.label}
            value={choice}
            values={[...tool.choices]}
            disabled={disabled}
            onChange={setChoice}
          />
          {!photo && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={disabled}
              onClick={() => setShowVideo(true)}
            >
              {video ? copy.videoSelected : copy.video}
            </Button>
          )}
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
          to={photo ? '/tools/image-generator' : '/tools/video-generator'}
          search={{ scopeId }}
        >
          {photo ? copy.images : copy.videos}
        </Link>
      </header>
      <section className="grid min-w-0 gap-4 rounded-[var(--radius-composer)] bg-card p-4">
        {photo ? (
          <StudioImageControls
            {...controls}
            onReuse={(v) => reuse(v.task.prompt, v.references)}
            onReference={(asset) => reference.replace([asset])}
          >
            {form}
          </StudioImageControls>
        ) : (
          <StudioVideoControls
            {...controls}
            video={video}
            onReference={setVideo}
            onReuse={(v) => {
              reuse(v.task.prompt, v.references)
              setVideo(v.videoReferences[0])
            }}
          >
            {form}
          </StudioVideoControls>
        )}
        <MaterialErrors refs={product} disabled={disabled} />
        <MaterialErrors refs={reference} disabled={disabled} />
      </section>
      {!photo && (
        <CreationDialog
          title={copy.video}
          open={showVideo}
          onOpenChange={(open) => {
            if (!upload.busy) setShowVideo(open)
          }}
        >
          <VideoInput {...material} asset={video} onChange={setVideo} upload={upload} />
        </CreationDialog>
      )}
    </div>
  )
}
