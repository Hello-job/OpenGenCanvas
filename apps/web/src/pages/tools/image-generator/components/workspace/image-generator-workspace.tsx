import { imageGeneratorMessages } from '@/i18n/messages/image-generator'
import { mediaWorkspaceMessages } from '@/i18n/messages/media-workspace'
import { Link } from '@tanstack/react-router'
import { CatalogBackLink } from '@/pages/tools/catalog'
import { TemplateReplicaDialog } from '../templates/template-replica-dialog'
import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, GraduationCap, Image, PanelsTopLeft } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@opengencanvas/ui/components/ui/beui/tabs'
import { CreationToolbar, type CreationLayout } from '@/components/platform/creation-toolbar'
import { ImageAcademy } from '../academy/image-academy'
import { cn } from '@opengencanvas/ui/lib/utils'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import { useImageCreationEditor } from '@/lib/image-creations'
import { CreationEditorForm } from '../generation/creation-editor-form'
import { TemplateGallery } from '../templates/template-gallery'
import { TemplateExamplesDialog, TemplatePickerDialog } from '../templates/template-dialogs'
import { CreationLibrary } from '@/components/media/image-creations/creation-library'
import { CreationVersionDetail } from '@/components/media/image-creations/creation-version-detail'
import { ImageToolCreations } from '../creations/creations'
import { productTools, type ProductTool } from '@opengencanvas/client/lib/product-set/tools'
import { creationResult } from '@/lib/image-creations/results'
import type { ImageCreation, ImageTemplate } from '@opengencanvas/client/types/image-creations'
import type { User } from '@/lib/auth'
import type { StudioProduct } from '../../types'

export function ImageWorkspace({
  user,
  scopeId,
  writable,
  initialTemplate,
  studioProject,
  onBusy,
}: {
  user: User
  scopeId: string
  writable: boolean
  studioProject?: StudioProduct
  initialTemplate?: ProductTool
  onBusy: (busy: boolean) => void
}) {
  const editor = useImageCreationEditor(
    user.id,
    scopeId,
    writable,
    initialTemplate,
    studioProject ? `studio:${studioProject.id}:${initialTemplate}` : undefined,
    false,
    studioProject,
  )
  const [view, setView] = useState('creations')
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const [opened, setOpened] = useState(false)
  const [picker, setPicker] = useState(false)
  const [mobileWorks, setMobileWorks] = useState(false)
  const [creationSearch, setCreationSearch] = useState('')
  const [layout, setLayout] = useState<CreationLayout>('original')
  const [size, setSize] = useState(1)
  const [showInfo, setShowInfo] = useState(true)
  const [records, setRecords] = useState('creations')
  const [legacyTool, setLegacyTool] = useState<ProductTool | 'free'>(initialTemplate ?? 'free')
  const [replica, setReplica] = useState<ImageTemplate>()
  const [examples, setExamples] = useState<ImageTemplate>()
  const client = useQueryClient()
  const selectionDisabled = editor.busy || !!editor.submission.pending || !editor.draft.ready
  const visibleTemplates =
    editor.templates.data?.templates.filter(
      (template) => !studioProject || template.productTool === initialTemplate,
    ) ?? []
  function showTemplates() {
    setPicker(true)
  }
  function chooseTemplate(template: ImageTemplate) {
    if (selectionDisabled) return false
    const sameTemplate =
      template.id === editor.raw.creation?.templateId &&
      template.revision === editor.raw.creation.templateRevision
    if (!sameTemplate) editor.newCreation(template.id)
    return true
  }
  function pickTemplate(template: ImageTemplate) {
    if (chooseTemplate(template)) setPicker(false)
  }
  useEffect(() => {
    onBusy(editor.busy)
    return () => onBusy(false)
  }, [editor.busy, onBusy])
  useEffect(() => {
    if (!editor.submission.result) return
    setView('creations')
    setMobileWorks(true)
    setPicker(false)
    setOpened(!!editor.submission.result.creationId)
    if (!editor.submission.result.creationId) {
      setRecords('legacy')
      setLegacyTool(
        editor.submission.result.tasks[0]?.productSet?.tool ??
          (editor.submission.result.tasks[0]?.productSet ? 'product-set' : 'free'),
      )
    }
    void client.invalidateQueries({ queryKey: ['image-creations', user.id, scopeId] })
    void client.invalidateQueries({ queryKey: ['image-creation', user.id, scopeId] })
  }, [editor.submission.result, client, user.id, scopeId])
  async function openCreation(creation: ImageCreation) {
    if (editor.busy || editor.submission.pending) return
    if (editor.creationId === creation.id) {
      setView('creations')
      setOpened(true)
      return
    }
    const version = creationResult(creation)
    if (!version) return
    editor.loadVersion(creation, version)
    setView('creations')
    setOpened(true)
  }
  return (
    <>
      <header className="flex h-14 shrink-0 items-center gap-3 px-3 md:px-5">
        {studioProject ? (
          <Link
            aria-label={imageGeneratorMessages.returnToMarketing}
            className="grid size-9 place-items-center rounded-lg hover:bg-field"
            to="/marketing-studio"
            search={{ scopeId, project: studioProject.id }}
          >
            <ArrowLeft className="size-3.5" />
          </Link>
        ) : (
          <CatalogBackLink
            scopeId={scopeId}
            fallback={
              initialTemplate
                ? imageGeneratorMessages.marketingAndProducts
                : imageGeneratorMessages.imageCategory
            }
          />
        )}
        <h1 className="font-semibold">
          {productTools.find((t) => t.id === initialTemplate)?.name ?? imageGeneratorMessages.title}
        </h1>
      </header>
      <div className="flex min-h-0 min-w-0 flex-1 gap-4 px-3 pb-3 text-sm md:px-5 md:pb-5">
        <aside
          aria-label={imageGeneratorMessages.parameters}
          className={cn(
            'min-h-0 flex-1 [scrollbar-width:thin] overflow-y-auto rounded-[20px] bg-card md:block md:w-[min(36vw,25rem)] md:flex-none',
            mobileWorks && 'hidden',
          )}
        >
          <div className="flex justify-end px-4 pt-2 md:hidden">
            <Button variant="ghost" size="sm" onClick={() => setMobileWorks(true)}>
              <Image className="size-3.5" />
              {mediaWorkspaceMessages.creations}
            </Button>
          </div>
          {!writable && (
            <span className="block px-4 pt-3 text-soft">{mediaWorkspaceMessages.readOnly}</span>
          )}
          <CreationEditorForm
            editor={editor}
            userId={user.id}
            scopeId={scopeId}
            productWorkspace={!!initialTemplate && !studioProject}
            onTemplates={showTemplates}
            onHelp={() => {
              setView('academy')
              setMobileWorks(true)
            }}
          />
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
                aria-label={imageGeneratorMessages.workspace}
                wrapperClassName="w-auto min-w-0 max-w-full flex-1"
                className="gap-1 bg-transparent p-0"
              >
                <TabsTrigger
                  value="creations"
                  aria-label={
                    initialTemplate
                      ? imageGeneratorMessages.history
                      : mediaWorkspaceMessages.creations
                  }
                  indicatorClassName="bg-contrast/5"
                  className="h-8 gap-2 px-3 [&_[data-tabs-label]]:text-foreground"
                >
                  <Image className="size-3.5" />
                  {initialTemplate
                    ? imageGeneratorMessages.history
                    : mediaWorkspaceMessages.creations}
                </TabsTrigger>
                <TabsTrigger
                  value="templates"
                  aria-label={mediaWorkspaceMessages.templates}
                  indicatorClassName="bg-contrast/5"
                  className="h-8 gap-2 px-3 [&_[data-tabs-label]]:text-foreground"
                >
                  <PanelsTopLeft className="size-3.5" />
                  {mediaWorkspaceMessages.templates}
                </TabsTrigger>
                {(!initialTemplate || studioProject || view === 'academy') && (
                  <TabsTrigger
                    value="academy"
                    aria-label={mediaWorkspaceMessages.academy}
                    indicatorClassName="bg-contrast/5"
                    className="h-8 gap-2 px-3 [&_[data-tabs-label]]:text-foreground"
                  >
                    <GraduationCap className="size-3.5" />
                    {mediaWorkspaceMessages.academy}
                  </TabsTrigger>
                )}
              </TabsList>
            }
            search={view === 'templates' ? search : creationSearch}
            onSearch={
              view === 'templates'
                ? setSearch
                : view === 'creations' && !opened && records === 'creations'
                  ? setCreationSearch
                  : undefined
            }
            searchLabel={
              view === 'templates'
                ? imageGeneratorMessages.searchTemplates
                : mediaWorkspaceMessages.searchCreations
            }
            layout={layout}
            onLayout={setLayout}
            size={size}
            onSize={setSize}
            showInfo={showInfo}
            onShowInfo={setShowInfo}
            layoutControls={view === 'creations'}
            filters={
              view === 'creations' && !opened && !studioProject ? (
                <>
                  <label className="grid gap-2 text-soft">
                    <span>{imageGeneratorMessages.recordType}</span>
                    <Select value={records} onValueChange={setRecords}>
                      <SelectTrigger aria-label={imageGeneratorMessages.recordType}>
                        {records === 'creations'
                          ? imageGeneratorMessages.creationRecords
                          : imageGeneratorMessages.oldRecords}
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="creations">
                          {imageGeneratorMessages.creationRecords}
                        </SelectItem>
                        <SelectItem value="legacy">{imageGeneratorMessages.oldRecords}</SelectItem>
                      </SelectContent>
                    </Select>
                  </label>
                  {records === 'legacy' && (
                    <label className="grid gap-2 text-soft">
                      <span>{imageGeneratorMessages.oldRecordType}</span>
                      <Select
                        value={legacyTool}
                        onValueChange={(value) => setLegacyTool(value as ProductTool | 'free')}
                      >
                        <SelectTrigger aria-label={imageGeneratorMessages.oldRecordType}>
                          {legacyTool === 'free'
                            ? imageGeneratorMessages.freeCreation
                            : productTools.find((tool) => tool.id === legacyTool)?.name}
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="free">
                            {imageGeneratorMessages.freeCreation}
                          </SelectItem>
                          {productTools.map((tool) => (
                            <SelectItem key={tool.id} value={tool.id}>
                              {tool.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </label>
                  )}
                  {!writable && (
                    <span className="text-soft">{mediaWorkspaceMessages.readOnly}</span>
                  )}
                </>
              ) : undefined
            }
            disabled={selectionDisabled}
            onNew={async () => {
              editor.newCreation(initialTemplate)
              setRecords('creations')
              setOpened(false)
              setView('creations')
              setMobileWorks(false)
            }}
          />
          <TabsContent
            value="templates"
            className={
              view === 'templates' ? 'm-0 min-h-0 min-w-0 flex-1 overflow-y-auto' : 'hidden'
            }
          >
            <TemplateGallery
              category={category}
              onCategoryChange={setCategory}
              templates={visibleTemplates}
              replicaActions={!studioProject}
              selected={editor.raw.creation?.templateId}
              disabled={selectionDisabled}
              loading={editor.templates.isPending}
              error={editor.templates.error?.message}
              search={search}
              onSelect={(template) => {
                if (template.productTool && !studioProject) setReplica(template)
                else void chooseTemplate(template)
              }}
              onReload={() => void editor.templates.refetch()}
              onExamples={setExamples}
            />
          </TabsContent>
          <TabsContent
            value="creations"
            className={view === 'creations' ? 'm-0 flex min-h-0 min-w-0 flex-1 flex-col' : 'hidden'}
          >
            {view === 'creations' && opened && editor.creationId ? (
              <CreationVersionDetail
                key={editor.creationId}
                editor={editor}
                userId={user.id}
                scopeId={scopeId}
                onBack={() => {
                  setRecords('creations')
                  setOpened(false)
                }}
                onEdit={() => setMobileWorks(false)}
              />
            ) : (
              <div className="min-h-0 flex-1 overflow-y-auto">
                {records === 'creations' ? (
                  <CreationLibrary
                    studioProjectId={studioProject?.id}
                    productTool={initialTemplate}
                    userId={user.id}
                    scopeId={scopeId}
                    onOpen={openCreation}
                    search={creationSearch}
                    layout={layout}
                    size={size}
                    showInfo={showInfo}
                  />
                ) : (
                  <ImageToolCreations
                    key={legacyTool}
                    userId={user.id}
                    scopeId={scopeId}
                    writable={writable}
                    models={editor.models}
                    onUsePrompt={(prompt) => {
                      editor.patch({ prompt })
                      setMobileWorks(false)
                    }}
                    onReference={(asset) => {
                      editor.references.addAsset(asset)
                      setMobileWorks(false)
                    }}
                    onReuse={(value) => {
                      editor.reuseLegacy(value)
                      setMobileWorks(false)
                    }}
                    reuseDisabled={editor.busy}
                    productSet={legacyTool !== 'free'}
                    productTool={legacyTool === 'free' ? undefined : legacyTool}
                    hideTitle
                    legacyOnly
                  />
                )}
              </div>
            )}
          </TabsContent>
          <TabsContent
            value="academy"
            className={view === 'academy' ? 'm-0 flex min-h-0 flex-1 flex-col' : 'hidden'}
          >
            <ImageAcademy />
          </TabsContent>
        </Tabs>
      </div>
      <TemplatePickerDialog
        open={picker}
        onOpenChange={setPicker}
        search={search}
        onSearch={setSearch}
        disabled={selectionDisabled}
        onSelect={pickTemplate}
        gallery={{
          templates: visibleTemplates,
          selected: editor.raw.creation?.templateId,
          loading: editor.templates.isPending,
          error: editor.templates.error?.message,
          onReload: () => void editor.templates.refetch(),
          onExamples: setExamples,
        }}
      />
      <TemplateExamplesDialog
        examples={examples}
        disabled={selectionDisabled}
        onClose={() => setExamples(undefined)}
        onCreate={
          writable
            ? (template) => {
                if (studioProject) {
                  if (!chooseTemplate(template)) return
                } else setReplica(template)
                setExamples(undefined)
                setPicker(false)
              }
            : undefined
        }
      />
      {replica && (
        <TemplateReplicaDialog
          key={replica.id}
          template={replica}
          userId={user.id}
          scopeId={scopeId}
          writable={writable}
          onClose={() => setReplica(undefined)}
        />
      )}
    </>
  )
}
