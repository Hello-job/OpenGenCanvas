import { videoGeneratorMessages } from '@/i18n/messages/video-generator'
import { mediaWorkspaceMessages } from '@/i18n/messages/media-workspace'
import { VideoEntryDialog } from '../inputs/video-entry-dialog'
import { findVideoWorkflow } from '@opengencanvas/client/lib/tool-catalog'
import { remakeModes, type RemakeMode } from '@/lib/video-tool/workflows'
import { VideoInput } from '@/components/media/references/video-input'
import { VideoExamples } from '../inputs/video-examples'
import { VideoMarkPicker } from '../generation/video-mark'
import { CatalogBackLink } from '@/pages/tools/catalog'
import { useEffect, useState } from 'react'
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { Clapperboard, GraduationCap, RotateCcw } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@opengencanvas/ui/components/ui/beui/tabs'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@opengencanvas/ui/components/ui/beui/select'
import { CreationToolbar, type CreationLayout } from '@/components/platform/creation-toolbar'
import { VideoAcademy } from '../academy/video-academy'
import { cn } from '@opengencanvas/ui/lib/utils'
import { VideoGeneratorForm } from '../generation/generation-form'
import { ImageToolReferences } from '@/components/media/references/image-reference-picker'
import { VideoToolCreations } from '../creations/creations'
import type { VideoToolTask, VideoAsset } from '@/types/video-tool'
import type { User } from '@/lib/auth'
import { AudioReference } from '../generation/audio-reference'
import { useVideoGenerator } from '../../hooks/use-video-generator'

export function VideoGeneratorWorkspace({
  user,
  scopeId,
  writable,
  onBusyChange,
  workflow,
  initialRemakeMode,
  initialVideo,
  initialPrompt,
}: {
  user: User
  scopeId: string
  writable: boolean
  initialVideo?: VideoAsset
  initialPrompt?: string
  initialRemakeMode?: RemakeMode['id']
  workflow?: 'edit' | 'remake' | 'extend'
  onBusyChange: (busy: boolean) => void
}) {
  const {
    catalog,
    models,
    model,
    settings,
    fields,
    changeModel,
    changeParameter,
    refreshModel,
    prompt,
    setPrompt,
    restorePrompt,
    mode,
    setMode,
    mark,
    setMark,
    video,
    changeVideo,
    audio,
    audioBusy,
    audioError,
    removeAudio,
    uploadAudio,
    references,
    upload,
    submission,
    disabled,
    issue,
    canGenerate,
    quoteError,
    cost,
    estimatedCredits,
    generate,
    reuse,
  } = useVideoGenerator({
    userId: user.id,
    scopeId,
    writable,
    workflow,
    initialRemakeMode,
    initialVideo,
    initialPrompt,
    onBusyChange,
  })
  const [selectedView, setView] = useState(workflow === 'remake' ? 'templates' : 'creations')
  const [mobileWorks, setMobileWorks] = useState(false)
  const [selectedTask, setSelectedTask] = useState<VideoToolTask | null>(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [layout, setLayout] = useState<CreationLayout>('original')
  const [size, setSize] = useState(1)
  const [showInfo, setShowInfo] = useState(true)
  const client = useQueryClient()
  const historyKey = ['video-tool', user.id, scopeId, 'tasks']
  const historyFetching = useIsFetching({ queryKey: historyKey }) > 0
  useEffect(() => {
    if (!submission.result) return
    setView('creations')
    setMobileWorks(true)
    setSelectedTask(submission.result)
  }, [submission.result])
  const title = findVideoWorkflow(workflow)?.name ?? videoGeneratorMessages.title
  const supportsTemplates = !!workflow || (model?.maxVideos ?? 0) > 0
  const view = selectedView === 'templates' && !supportsTemplates ? 'creations' : selectedView
  if (
    (workflow === 'edit' || workflow === 'extend') &&
    !video &&
    !submission.pending &&
    !submission.result
  ) {
    return (
      <VideoEntryDialog
        title={title}
        userId={user.id}
        scopeId={scopeId}
        upload={upload}
        disabled={!writable}
        onPick={changeVideo}
      />
    )
  }
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col text-sm">
      <header className="flex h-14 shrink-0 items-center gap-3 px-3 md:px-5">
        <CatalogBackLink scopeId={scopeId} fallback={videoGeneratorMessages.videoCategory} />
        <h1 className="font-semibold">{title}</h1>
      </header>
      <div className="flex min-h-0 min-w-0 flex-1 gap-4 px-3 pb-3 md:px-5 md:pb-5">
        <aside
          aria-label={title + videoGeneratorMessages.parameterSuffix}
          className={cn(
            'flex min-h-0 flex-1 flex-col overflow-hidden rounded-[20px] bg-card md:flex md:w-[min(36vw,25rem)] md:flex-none',
            mobileWorks && 'hidden',
          )}
        >
          <div className="flex shrink-0 justify-end px-4 pt-2 md:hidden">
            <Button variant="ghost" size="sm" onClick={() => setMobileWorks(true)}>
              <Clapperboard className="size-3.5" />
              {view === 'templates'
                ? mediaWorkspaceMessages.templates
                : view === 'academy'
                  ? videoGeneratorMessages.help
                  : mediaWorkspaceMessages.creations}
            </Button>
          </div>
          {!writable && (
            <span className="block px-4 pt-3 text-soft">{mediaWorkspaceMessages.readOnly}</span>
          )}
          <VideoGeneratorForm
            workflowTitle={workflow ? title : undefined}
            onHelp={() => {
              setView('academy')
              setMobileWorks(true)
            }}
            models={models}
            model={model}
            settings={settings}
            fields={fields}
            prompt={prompt}
            disabled={disabled}
            generating={submission.busy}
            canGenerate={!!canGenerate}
            issue={issue}
            error={catalog.error?.message || submission.error || audioError || quoteError || ''}
            cost={cost}
            estimatedCredits={estimatedCredits}
            onModel={changeModel}
            onParameter={changeParameter}
            onRefreshModel={refreshModel}
            onPrompt={setPrompt}
            onGenerate={generate}
            references={
              <>
                {(model?.supportsAudioReference || audio) && (
                  <AudioReference
                    asset={audio}
                    disabled={disabled || submission.busy}
                    busy={audioBusy}
                    onRemove={removeAudio}
                    onUpload={(file) => void uploadAudio(file)}
                  />
                )}
                {workflow === 'remake' && (
                  <div
                    role="group"
                    aria-label={videoGeneratorMessages.remakeMode}
                    className="flex gap-1 rounded-xl bg-tool-fill p-1"
                  >
                    {remakeModes.map((option) => (
                      <Button
                        type="button"
                        variant="ghost"
                        key={option.id}
                        disabled={submission.busy || upload.busy}
                        aria-pressed={mode.id === option.id}
                        className={cn(
                          'flex-1 px-2',
                          mode.id === option.id && 'bg-accent text-foreground',
                        )}
                        onClick={() => setMode(option)}
                      >
                        {option.name}
                      </Button>
                    ))}
                  </div>
                )}
                {(workflow || (model?.maxVideos ?? 0) > 0 || video) && (
                  <VideoInput
                    userId={user.id}
                    scopeId={scopeId}
                    asset={video}
                    disabled={disabled || submission.busy}
                    upload={upload}
                    onChange={changeVideo}
                    label={
                      workflow === 'remake' ? mode.video : videoGeneratorMessages.referenceVideo
                    }
                  />
                )}
                {workflow === 'edit' && video && (
                  <VideoMarkPicker
                    key={video.id}
                    asset={video}
                    mark={mark}
                    onMark={setMark}
                    disabled={disabled || submission.busy}
                  />
                )}
                {(workflow !== 'edit' || (model?.maxImages ?? 0) > 0) && (
                  <ImageToolReferences
                    label={
                      workflow === 'remake'
                        ? mode.image
                        : model?.inputImageRole === 'first_frame'
                          ? videoGeneratorMessages.firstFrame
                          : videoGeneratorMessages.reference
                    }
                    uploadLabel={workflow === 'remake' ? mode.image : undefined}
                    product={workflow === 'remake'}
                    styleControl={null}
                    userId={user.id}
                    scopeId={scopeId}
                    references={references}
                    limit={Math.min(4, model?.maxImages ?? 0)}
                    disabled={disabled || submission.busy}
                  />
                )}
              </>
            }
            recovery={
              submission.pending ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={submission.busy}
                    onClick={() => {
                      if (submission.pending) void submission.reconcile(submission.pending)
                    }}
                  >
                    <RotateCcw className="size-3.5" />
                    {videoGeneratorMessages.checkTask}
                  </Button>
                  {submission.retryable && (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={submission.busy || !writable}
                      onClick={() => {
                        if (submission.pending) void submission.submit(submission.pending)
                      }}
                    >
                      {videoGeneratorMessages.retryRequest}
                    </Button>
                  )}
                </div>
              ) : null
            }
          />
          {catalog.isError && (
            <Button variant="ghost" onClick={() => void catalog.refetch()} className="mx-5 mb-5">
              {videoGeneratorMessages.reloadModels}
            </Button>
          )}
        </aside>
        <Tabs
          value={view}
          onValueChange={setView}
          variant="pill"
          className={cn(
            'min-h-0 min-w-0 flex-1 flex-col rounded-[20px] border border-line bg-workspace md:flex',
            mobileWorks ? 'flex' : 'hidden',
          )}
        >
          <div className="flex justify-end px-4 pt-2 md:hidden">
            <Button variant="ghost" size="sm" onClick={() => setMobileWorks(false)}>
              {mediaWorkspaceMessages.returnToGenerator}
            </Button>
          </div>
          <CreationToolbar
            tabs={
              <TabsList
                aria-label={videoGeneratorMessages.workspace}
                wrapperClassName="w-auto min-w-0 flex-1"
                className="gap-1 bg-transparent p-0"
              >
                {supportsTemplates && (
                  <TabsTrigger value="templates" className="h-8 px-3">
                    {mediaWorkspaceMessages.templates}
                  </TabsTrigger>
                )}
                <TabsTrigger
                  value="creations"
                  aria-label={mediaWorkspaceMessages.creations}
                  indicatorClassName="bg-contrast/5"
                  className="h-8 gap-2 px-3 [&_[data-tabs-label]]:text-foreground"
                >
                  <Clapperboard className="size-3.5" />
                  {mediaWorkspaceMessages.creations}
                </TabsTrigger>
                <TabsTrigger
                  value="academy"
                  aria-label={mediaWorkspaceMessages.academy}
                  indicatorClassName="bg-contrast/5"
                  className="h-8 gap-2 px-3 [&_[data-tabs-label]]:text-foreground"
                >
                  <GraduationCap className="size-3.5" />
                  {mediaWorkspaceMessages.academy}
                </TabsTrigger>
              </TabsList>
            }
            search={search}
            onSearch={view === 'creations' ? setSearch : undefined}
            searchLabel={mediaWorkspaceMessages.searchCreations}
            layout={layout}
            onLayout={setLayout}
            size={size}
            onSize={setSize}
            showInfo={showInfo}
            onShowInfo={setShowInfo}
            disabled={submission.busy}
            onRefresh={
              view === 'creations'
                ? () => void client.invalidateQueries({ queryKey: historyKey })
                : undefined
            }
            refreshing={historyFetching}
            filters={
              view === 'creations' ? (
                <div className="grid gap-2">
                  <span className="text-soft">{videoGeneratorMessages.taskStatus}</span>
                  <Select
                    value={status || 'all'}
                    onValueChange={(value) => setStatus(value === 'all' ? '' : value)}
                  >
                    <SelectTrigger aria-label={videoGeneratorMessages.taskStatus}>
                      {(
                        {
                          active: videoGeneratorMessages.generating,
                          succeeded: videoGeneratorMessages.generated,
                          failed: videoGeneratorMessages.failed,
                          uncertain: videoGeneratorMessages.needsReview,
                        } as Record<string, string>
                      )[status] ?? videoGeneratorMessages.allStatuses}
                    </SelectTrigger>
                    <SelectContent>
                      {[
                        ['all', videoGeneratorMessages.allStatuses],
                        ['active', videoGeneratorMessages.generating],
                        ['succeeded', videoGeneratorMessages.generated],
                        ['failed', videoGeneratorMessages.failed],
                        ['uncertain', videoGeneratorMessages.needsReview],
                      ].map(([value, label]) => (
                        <SelectItem key={value} value={value}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : undefined
            }
          />
          {supportsTemplates && (
            <TabsContent value="templates" className="m-0 overflow-auto">
              <VideoExamples
                key={mode.id}
                mode={workflow === 'remake' ? mode : undefined}
                disabled={disabled || upload.busy || submission.busy}
                onChoose={(ex) => {
                  void upload.upload(ex)
                  setMobileWorks(false)
                }}
              />
            </TabsContent>
          )}
          <TabsContent
            value="creations"
            className={view === 'creations' ? 'm-0 flex min-h-0 flex-1 flex-col' : 'hidden'}
          >
            <VideoToolCreations
              selected={selectedTask}
              onSelect={setSelectedTask}
              search={search}
              status={status}
              layout={layout}
              size={size}
              showInfo={showInfo}
              userId={user.id}
              scopeId={scopeId}
              writable={!disabled}
              taskWritable={writable}
              onUsePrompt={(value) => {
                restorePrompt(value)
                setMobileWorks(false)
              }}
              onReference={(value) => {
                changeVideo(value)
                setMobileWorks(false)
              }}
              models={models}
              onReuse={(input) => {
                reuse(input)
                setMobileWorks(false)
              }}
              reuseDisabled={submission.busy || upload.busy || audioBusy || references.uploading}
            />
          </TabsContent>
          <TabsContent
            value="academy"
            className={view === 'academy' ? 'm-0 flex min-h-0 flex-1 flex-col' : 'hidden'}
          >
            <VideoAcademy />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  )
}
