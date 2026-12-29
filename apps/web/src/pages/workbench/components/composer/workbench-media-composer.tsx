import { workbenchMediaMessages } from '@/i18n/messages/workbench-media'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from '@tanstack/react-router'
import { ArrowUpRight, FolderOpen, Plus, Upload, Video } from 'lucide-react'
import { cn } from '@opengencanvas/ui/lib/utils'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { ImageLibraryDialog } from '@/components/platform/image-library-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useImageToolReferences } from '@/lib/media/hooks/use-image-tool-references'
import { useVideoInput } from '@/lib/media/hooks/use-video-input'
import { StudioImageControls, StudioVideoControls, MaterialErrors } from '@/pages/creative-studios'
import { ReferenceThumbnail } from '@/components/media/references/reference-thumbnail'
import { VideoLibraryDialog } from '@/components/media/references/video-reference'
import type { VideoAsset } from '@/types/video-tool'

export function WorkbenchMediaComposer({
  kind,
  userId,
  scopeId,
  writable,
  modePicker,
  imageExamples,
  active = true,
  onBusyChange,
  onDirtyChange,
}: {
  kind: 'image' | 'video'
  userId: string
  scopeId: string
  writable: boolean
  imageExamples?: (props: {
    modelName?: string
    disabled: boolean
    onApply: (prompt: string) => void
  }) => ReactNode
  modePicker?: ReactNode
  active?: boolean
  onBusyChange?: (busy: boolean) => void
  onDirtyChange?: (dirty: boolean) => void
}) {
  const images = useImageToolReferences(scopeId, 4)
  const [video, setVideo] = useState<VideoAsset>()
  const upload = useVideoInput(scopeId, setVideo)
  const [prompt, setPrompt] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [settingsDirty, setSettingsDirty] = useState(false)
  const [library, setLibrary] = useState<'image' | 'video'>()
  const [sourceError, setSourceError] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const textarea = useRef<HTMLTextAreaElement>(null)
  const videoMode = kind === 'video'
  const uploading = images.uploading || upload.busy
  const busy = uploading || submitting
  const dirty = !!(
    prompt ||
    images.assets.length ||
    video ||
    images.failed.length ||
    upload.retry ||
    settingsDirty
  )
  const locked = busy || !writable
  const canAddImage = images.assets.length < 4 && !images.failed.length
  useEffect(() => {
    onBusyChange?.(busy)
  }, [onBusyChange, busy])
  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [onDirtyChange, dirty])
  function addFiles(files: File[]) {
    if (locked || !files.length) return
    const clips = files.filter((f) => f.type === 'video/mp4' || /\.mp4$/i.test(f.name))
    const pictures = files.filter((f) => !clips.includes(f))
    if (clips.length && (!videoMode || clips.length > 1 || video)) {
      setSourceError(
        videoMode ? workbenchMediaMessages.singleVideo : workbenchMediaMessages.imageFileRequired,
      )
      return
    }
    if (pictures.length && (!canAddImage || pictures.length + images.assets.length > 4)) {
      setSourceError(workbenchMediaMessages.tooManyReferences)
      return
    }
    setSourceError('')
    if (pictures.length) images.addFiles(pictures)
    if (clips[0]) void upload.upload(clips[0])
  }
  const edit = (submit: ReactNode, params: ReactNode) => (
    <div
      aria-label={
        videoMode ? workbenchMediaMessages.videoComposer : workbenchMediaMessages.imageComposer
      }
      className="grid min-h-[158px] w-full min-w-0 shrink-0 content-between gap-4 rounded-3xl border border-line bg-[#1c1c1c] p-4 focus-within:border-border-strong light:bg-field"
      onDragOver={(event) => {
        if (!locked && event.dataTransfer.types.includes('Files')) event.preventDefault()
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        addFiles(Array.from(event.dataTransfer.files))
      }}
    >
      <div className="flex min-w-0 flex-wrap items-start gap-3 sm:flex-nowrap">
        <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2 sm:max-w-[45%]">
          {images.assets.map((a) => (
            <ReferenceThumbnail
              key={a.id}
              disabled={locked}
              removeLabel={workbenchMediaMessages.removeImage}
              onRemove={() => images.remove(a.id)}
            >
              <img
                alt={workbenchMediaMessages.referenceImage}
                src={a.url}
                className="size-full rounded-lg object-cover"
              />
            </ReferenceThumbnail>
          ))}
          {video && (
            <ReferenceThumbnail
              disabled={locked}
              removeLabel={workbenchMediaMessages.removeVideo}
              onRemove={() => {
                upload.clearError()
                setVideo(undefined)
              }}
            >
              <video
                aria-label={workbenchMediaMessages.selectedVideo}
                muted
                playsInline
                preload="metadata"
                src={video.url}
                className="size-full rounded-lg object-cover"
              />
            </ReferenceThumbnail>
          )}
          {(canAddImage || (videoMode && !video)) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  aria-label={workbenchMediaMessages.addReference}
                  disabled={locked}
                  className="relative m-1 h-16 w-12 shrink-0 overflow-visible rounded-lg border border-line bg-card p-0 before:absolute before:inset-0 before:-rotate-6 before:rounded-lg before:border before:border-border before:bg-secondary hover:before:bg-surface-hover"
                >
                  {uploading ? (
                    <Spinner className="relative" aria-hidden />
                  ) : (
                    <Plus className="relative size-3.5" />
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onSelect={() => file.current?.click()}>
                  <Upload className="size-3.5" />
                  {workbenchMediaMessages.uploadFromDevice}
                </DropdownMenuItem>
                <DropdownMenuItem disabled={!canAddImage} onSelect={() => setLibrary('image')}>
                  <FolderOpen className="size-3.5" />
                  {workbenchMediaMessages.chooseFromImageLibrary}
                </DropdownMenuItem>
                {videoMode && (
                  <DropdownMenuItem onSelect={() => setLibrary('video')}>
                    <Video className="size-3.5" />
                    {workbenchMediaMessages.chooseFromVideoLibrary}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <input
            ref={file}
            hidden
            type="file"
            multiple
            accept={
              videoMode
                ? 'image/png,image/webp,image/jpeg,video/mp4,.mp4'
                : 'image/png,image/webp,image/jpeg'
            }
            aria-label={workbenchMediaMessages.uploadReference}
            disabled={locked}
            onChange={(e) => {
              addFiles(Array.from(e.target.files ?? []))
              e.target.value = ''
            }}
          />
        </div>
        <textarea
          ref={textarea}
          aria-label={
            videoMode ? workbenchMediaMessages.videoPrompt : workbenchMediaMessages.imagePrompt
          }
          aria-readonly={!writable}
          readOnly={locked}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={
            videoMode
              ? workbenchMediaMessages.videoPlaceholder
              : workbenchMediaMessages.imagePlaceholder
          }
          className={cn(
            'min-h-[68px] min-w-36 flex-1 resize-none bg-transparent py-1 text-sm leading-6 text-foreground outline-none placeholder:text-placeholder focus-visible:outline-none',
            imageExamples && '[field-sizing:content] max-h-[min(40dvh,360px)]',
          )}
        />
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-1">
        {modePicker}
        {modePicker ? (
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1 max-sm:order-first max-sm:basis-full">
            {params}
          </div>
        ) : (
          params
        )}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {videoMode && (
            <Link
              to="/tools/video-generator"
              search={{ scopeId, workflow: 'remake', remakeMode: 'motion' }}
              disabled={busy}
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-soft hover:bg-accent hover:text-foreground aria-disabled:opacity-50"
            >
              {workbenchMediaMessages.motionImitation}
              <ArrowUpRight className="size-3.5" aria-hidden />
            </Link>
          )}
          {submit}
        </div>
      </div>
    </div>
  )
  const props = {
    userId,
    scopeId,
    writable,
    workbench: true,
    active,
    locked: uploading || !!images.failed.length || !!(images.error || upload.error || sourceError),
    prompt,
    images: images.assets,
    onBusy: setSubmitting,
    onSettingsDirty: setSettingsDirty,
    onPrompt: setPrompt,
  }
  return (
    <section
      aria-label={
        videoMode ? workbenchMediaMessages.videoGeneration : workbenchMediaMessages.imageGeneration
      }
      className={cn(
        'mx-auto grid w-full max-w-[1010px] gap-2',
        imageExamples && 'flex min-h-0 max-w-[800px] flex-col',
      )}
    >
      {videoMode ? (
        <StudioVideoControls
          {...props}
          video={video}
          onReference={(v) => {
            upload.clearError()
            setVideo(v)
          }}
          onReuse={(v) => {
            images.replace(v.references)
            setVideo(v.videoReferences[0])
            upload.clearError()
            setPrompt(v.task.prompt)
          }}
        >
          {edit}
        </StudioVideoControls>
      ) : (
        <StudioImageControls
          {...props}
          sidebar={!!imageExamples}
          onReference={images.addAsset}
          onReuse={(v) => {
            images.replace(v.references)
            setPrompt(v.task.userPrompt ?? v.task.prompt)
          }}
        >
          {(submit, params, controls) => (
            <>
              {imageExamples?.({
                modelName: controls.modelName,
                disabled: controls.disabled,
                onApply: (value) => {
                  setPrompt(value)
                  controls.applyRatio()
                  textarea.current?.focus({ preventScroll: true })
                },
              })}
              {edit(submit, params)}
            </>
          )}
        </StudioImageControls>
      )}
      <MaterialErrors refs={images} disabled={locked} />
      <FormError>{sourceError || upload.error}</FormError>
      {(sourceError || images.error || (upload.error && !upload.retry)) && (
        <Button
          size="sm"
          variant="ghost"
          disabled={locked}
          className="justify-self-start"
          onClick={() => {
            setSourceError('')
            if (!upload.retry) upload.clearError()
            if (images.error && !images.failed.length) images.replace(images.assets)
          }}
        >
          {workbenchMediaMessages.ignoreFailedMaterial}
        </Button>
      )}
      {upload.retry && (
        <div className="flex gap-2">
          <Button size="sm" disabled={locked} onClick={upload.retry}>
            {workbenchMediaMessages.retryVideoUpload}
          </Button>
          <Button size="sm" variant="ghost" disabled={locked} onClick={upload.clearError}>
            {workbenchMediaMessages.cancelUpload}
          </Button>
        </div>
      )}
      <ImageLibraryDialog
        open={active && library === 'image'}
        onOpenChange={(v) => {
          if (!v) setLibrary(undefined)
        }}
        userId={userId}
        scopeId={scopeId}
        disabled={locked}
        exclude={images.assets.map((a) => a.id)}
        onPick={(a) => {
          setSourceError('')
          images.addAsset(a)
        }}
      />
      {videoMode && (
        <VideoLibraryDialog
          open={active && library === 'video'}
          onOpenChange={(v) => {
            if (!v) setLibrary(undefined)
          }}
          userId={userId}
          scopeId={scopeId}
          disabled={locked}
          onPick={(a) => {
            setSourceError('')
            upload.clearError()
            setVideo(a)
          }}
        />
      )}
    </section>
  )
}
