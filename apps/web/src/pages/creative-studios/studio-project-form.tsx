import { useRef, useState, useMemo, type ReactNode } from 'react'
import { useBlocker } from '@tanstack/react-router'
import {
  ArrowUp,
  BookOpen,
  FileUp,
  LayoutDashboard,
  Palette,
  Paperclip,
  Plus,
  Settings2,
  ShoppingBag,
  Video,
} from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@opengencanvas/ui/components/ui/beui/tabs'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { cn } from '@opengencanvas/ui/lib/utils'
import { useImageToolReferences } from '@/lib/media/hooks/use-image-tool-references'
import { useVideoInput } from '@/lib/media/hooks/use-video-input'
import { VideoInput } from '@/components/media/references/video-input'
import { createStudioProject } from '@/pages/canvas/services/canvases'
import type { CanvasSummary, StudioProjectInput } from '@/types/canvas'
import type { VideoAsset, VideoToolReuse } from '@/types/video-tool'
import type { ProductTool } from '@opengencanvas/client/lib/product-set/tools'
import { CreationDialog } from '@/components/platform/creation-dialog'
import { StudioMaterial, MaterialErrors } from './components/studio-material'
import { StudioVideoControls } from './components/studio-video-controls'
import { MarketingComposer, type MarketingType } from './components/marketing-composer'
import { StudioImageControls } from './components/studio-image-controls'
import type { ImageAsset } from '@opengencanvas/client/types/image-generation'
import { MarketingHero, MarketingTools, StudioGallery } from './components/studio-gallery'
import { ChoiceChip, StyleGrid, TopicGrid } from './components/drama-options'
import { studioCover, dramaPresets, type StudioPreset, type StudioMode } from './studio-presets'

const dramaModes = [
  ['script', '上传剧本', FileUp],
  ['idea', '剧本创作', BookOpen],
  ['redraw', '转绘', Palette],
  ['commerce-drama', '电商短剧', ShoppingBag],
] as const
type Options = {
  style?: string
  ratio?: string
  region?: string
  episodes?: string
  topics?: string[]
  hook?: string
  concept?: string
  preference?: string
}
type Panel =
  | '风格库'
  | '题材'
  | '选题库'
  | '参考内容'
  | '项目设置'
  | '参考视频'
  | '短剧画布'
  | '营销项目'
export function StudioProjectForm({
  studio,
  userId,
  scopeId,
  writable,
  onOpen,
  recent,
}: {
  studio: 'drama' | 'marketing'
  userId: string
  scopeId: string
  writable: boolean
  onOpen: (row: CanvasSummary, tool?: ProductTool, canvas?: boolean) => Promise<void>
  recent: ReactNode
}) {
  const marketing = studio === 'marketing'
  const [marketingType, setMarketingType] = useState<MarketingType>('视频生成')
  const [imageStyle, setImageStyle] = useState<string>()
  const [agentKind, setAgentKind] = useState<'marketing' | 'commerce-drama'>('marketing')
  const [mode, setMode] = useState<StudioMode>(marketing ? 'marketing' : 'idea')
  const [briefs, setBriefs] = useState<Partial<Record<StudioMode, string>>>({})
  const [byMode, setOptions] = useState<Partial<Record<StudioMode, Options>>>({})
  const [name, setName] = useState(''),
    [files, setFiles] = useState<Partial<Record<StudioMode, string>>>({}),
    [paste, setPaste] = useState(false)
  const [panel, setPanel] = useState<Panel>(),
    [preview, setPreview] = useState<StudioPreset>()
  const [busy, setBusy] = useState(false),
    [sending, setSending] = useState(false),
    [reading, setReading] = useState(false),
    [error, setError] = useState('')
  const product = useImageToolReferences(scopeId, 1),
    actor = useImageToolReferences(scopeId, 1),
    reference = useImageToolReferences(scopeId, 1)
  const [novel, setNovel] = useState('')
  const [sourceLink, setSourceLink] = useState('')
  const [videos, setVideos] = useState<Partial<Record<StudioMode, VideoAsset>>>({})
  const video = videos[mode]
  const changeVideo = (v?: VideoAsset) => setVideos((old) => ({ ...old, [mode]: v }))
  const upload = useVideoInput(scopeId, changeVideo)
  const doc = useRef<HTMLInputElement>(null),
    composer = useRef<HTMLDivElement>(null),
    promptRef = useRef<HTMLTextAreaElement>(null)
  const lock = useRef(false),
    accepted = useRef(false),
    request = useRef<{ id: string; body: string } | undefined>(undefined)
  const filename = files[mode]
  const brief = briefs[mode] ?? '',
    opts = byMode[mode] ?? {}
  const patch = (v: Partial<Options>) =>
    setOptions((old) => ({ ...old, [mode]: { ...old[mode], ...v } }))
  const changeBrief = (v: string) => setBriefs((old) => ({ ...old, [mode]: v }))
  const style = marketingType === '图片生成' && marketing ? imageStyle : opts.style
  const changeStyle = (style?: string) => {
    if (marketing && marketingType === '图片生成') setImageStyle(style)
    else patch({ style })
  }
  const inCommerce = marketing || mode === 'commerce-drama'
  const productImage = inCommerce ? product.assets[0] : undefined,
    character = inCommerce ? actor.assets[0] : undefined
  const general = mode === 'idea' || marketing ? reference.assets[0] : undefined
  const materials = useMemo(
    () => [general, productImage, character].filter((a) => a !== undefined),
    [general, productImage, character],
  )
  const roleLine = [general && '参考', productImage && '商品', character && '角色']
    .filter(Boolean)
    .map((r, i) => '图' + (i + 1) + '为' + r)
    .join('，')
  const hasIdeaSource = mode === 'idea' && !!(novel || sourceLink.trim() || general || video)
  const marketingSourceOnly = marketing && marketingType === 'Agent 模式' && !!(general || video)
  const formatted = [
    brief.trim() ||
      (hasIdeaSource
        ? '根据参考内容创作短剧。'
        : marketingSourceOnly
          ? '根据参考内容进行营销创作。'
          : ''),
    mode === 'idea' && novel && '参考文本：\n' + novel,
    mode === 'idea' && sourceLink.trim() && '参考链接：' + sourceLink.trim(),
    opts.style && '风格：' + opts.style,
    opts.topics?.length && '题材：' + opts.topics.join('、'),
    opts.ratio && '构图比例：' + opts.ratio,
    opts.region && '目标地区：' + opts.region,
    opts.episodes && '集数：' + opts.episodes,
    opts.concept && '创意：' + opts.concept,
    opts.preference && '偏好：' + opts.preference,
    opts.hook && '开场：' + opts.hook,
  ]
    .filter(Boolean)
    .join('\n')
  const videoPrompt =
    mode === 'redraw'
      ? [
          brief.trim() || '按参考视频的时序重绘画面',
          opts.style && '风格：' + opts.style,
          opts.region && '目标地区：' + opts.region,
        ]
          .filter(Boolean)
          .join('\n')
      : [roleLine, style && '营销风格：' + style, brief.trim()].filter(Boolean).join('\n')
  const uploading =
    product.uploading || actor.uploading || reference.uploading || upload.busy || reading
  const locked = busy || sending || uploading || !writable
  const hasDraft = !!(
    name ||
    imageStyle ||
    novel ||
    sourceLink ||
    Object.values(briefs).some(Boolean) ||
    Object.values(byMode).some((o) => Object.values(o).some(Boolean)) ||
    product.assets.length ||
    actor.assets.length ||
    reference.assets.length ||
    Object.values(videos).some(Boolean)
  )
  useBlocker({
    shouldBlockFn: () => !accepted.current && (lock.current || uploading || sending),
    enableBeforeUnload: hasDraft || uploading || sending,
  })
  function clearDraft() {
    setName('')
    setNovel('')
    setSourceLink('')
    setBriefs({})
    setFiles({})
    setOptions({})
    setVideos({})
    setImageStyle(undefined)
    setPaste(false)
    product.replace([])
    actor.replace([])
    reference.replace([])
    setError('')
    upload.clearError()
  }
  const switchMode = (next: StudioMode) => {
    if (next === mode || locked) return
    clearDraft()
    setMode(next)
    setError('')
    setPanel(undefined)
  }
  async function importText(file?: File) {
    if (!file || locked) return
    const target = mode
    setReading(true)
    try {
      if (!/\.(txt|md)$/i.test(file.name) || file.size > 32000)
        throw new Error('请选择 8000 字以内的 TXT 或 Markdown 文本')
      const value = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
      if (!value.trim() || value.includes('\0') || Array.from(value).length > 8000)
        throw new Error('文本须为 1 至 8000 字')
      if (target === 'idea') {
        setNovel(value)
      } else {
        setBriefs((old) => ({ ...old, [target]: value }))
        setPaste(true)
      }
      setFiles((old) => ({ ...old, [target]: file.name }))
      setError('')
      setPanel(undefined)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '文件读取失败')
    } finally {
      setReading(false)
    }
  }
  const failedUpload = product.failed.length + actor.failed.length + reference.failed.length > 0
  const canProject =
    !locked &&
    !failedUpload &&
    (inCommerce
      ? mode === 'commerce-drama'
        ? !!productImage
        : !!(brief.trim() || productImage || character || marketingSourceOnly)
      : !!brief.trim() || hasIdeaSource)
  async function create(
    tool?: ProductTool,
    kind: StudioProjectInput['kind'] = mode === 'commerce-drama' ? 'commerce-drama' : studio,
    canvas = false,
  ) {
    if (!canProject || lock.current) return
    if (kind === 'commerce-drama' && !productImage) {
      setError('请先添加商品图')
      return
    }
    if (mode === 'idea' && sourceLink.trim()) {
      const link = URL.canParse(sourceLink.trim()) ? new URL(sourceLink.trim()) : undefined
      if (!link || !['https:', 'http:'].includes(link.protocol) || link.username || link.password) {
        setError('请填写有效的 HTTP 或 HTTPS 参考链接')
        return
      }
    }
    const input: StudioProjectInput = {
      scopeId,
      kind,
      name:
        name.trim() ||
        brief.trim().split('\n')[0]?.slice(0, 32) ||
        filename ||
        (marketing ? '营销项目' : '新短剧'),
      brief: formatted,
      productAssetId: productImage?.id,
      referenceAssetId: general?.id,
      characterAssetId: character?.id,
      videoAssetId: video?.id,
    }
    if (Array.from(formatted).length > 8000) {
      setError('正文和创作参数合计超过 8000 字，请缩短正文')
      return
    }
    const body = JSON.stringify(input)
    if (request.current?.body !== body) request.current = { id: crypto.randomUUID(), body }
    setError('')
    lock.current = true
    setBusy(true)
    try {
      const row = await createStudioProject(request.current.id, input)
      accepted.current = true
      await onOpen(row, tool, canvas)
    } catch (cause) {
      accepted.current = false
      setError(cause instanceof Error ? cause.message : '项目创建失败')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  function apply(p: StudioPreset) {
    if (locked) return
    const next: StudioMode = marketing
      ? 'marketing'
      : p.category === '电商短剧'
        ? 'commerce-drama'
        : 'idea'
    clearDraft()
    setMode(next)
    setBriefs((old) => ({ ...old, [next]: p.prompt }))
    if (p.style) setOptions((old) => ({ ...old, [next]: { ...old[next], style: p.style } }))
    setPreview(undefined)
    setPanel(undefined)
    composer.current?.scrollIntoView({ block: 'center' })
    requestAnimationFrame(() => promptRef.current?.focus({ preventScroll: true }))
  }
  function reusePrompt(text: string, refs: ImageAsset[]) {
    const lines = text.split('\n')
    const tagged = /^图1为(参考|商品|角色)(，图[23]为(参考|商品|角色))*$/.test(lines[0])
    const roles = tagged
      ? lines
          .shift()!
          .split('，')
          .map((s) => s.slice(3))
      : []
    if (!marketing) setOptions((old) => ({ ...old, [mode]: {} }))
    if (marketing) {
      const style = lines[0]?.startsWith('营销风格：') ? lines.shift()!.slice(5) : undefined
      changeStyle(style)
    }
    changeBrief(lines.join('\n'))

    if (marketing) {
      for (const [label, holder] of [
        ['参考', reference],
        ['商品', product],
        ['角色', actor],
      ] as const) {
        const i = roles.indexOf(label)
        holder.replace(i < 0 ? [] : refs.slice(i, i + 1))
      }
      if (!tagged && refs.length) reference.replace(refs.slice(0, 1))
    }
  }
  function adoptPrompt(text: string) {
    if (!marketing) {
      setOptions((old) => ({ ...old, [mode]: {} }))
      changeBrief(text)
      return
    }
    const lines = text.split('\n')
    if (roleLine && lines[0] === roleLine) lines.shift()
    if (style && lines[0] === '营销风格：' + style) lines.shift()
    changeBrief(lines.join('\n'))
  }
  function reuse(input: VideoToolReuse) {
    reusePrompt(input.task.prompt, input.references)
    changeVideo(input.videoReferences[0])
  }
  const materialProps = { scopeId, userId, disabled: locked }
  const prompt = (placeholder: string) => (
    <textarea
      ref={promptRef}
      aria-label={mode === 'script' ? '剧本正文' : '创作要求'}
      disabled={locked}
      value={brief}
      onChange={(e) => changeBrief(e.target.value)}
      placeholder={placeholder}
      maxLength={8000}
      className="min-h-24 min-w-0 flex-1 resize-none rounded-xl border-0 bg-transparent p-3 text-sm leading-6 outline-none placeholder:text-muted-foreground focus-visible:outline-none"
    />
  )
  const input = (
    <input
      hidden
      type="file"
      ref={doc}
      accept=".txt,.md"
      aria-label="剧本文件"
      onChange={(e) => {
        void importText(e.target.files?.[0])
        e.target.value = ''
      }}
    />
  )
  const btn = (title: string, content: ReactNode, action: () => void) => (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      disabled={locked}
      onClick={action}
      aria-label={title}
      className="shrink-0 rounded-lg px-2"
    >
      {content}
    </Button>
  )
  const videoSlot = (label: string, large = false) => (
    <button
      type="button"
      aria-label={label}
      disabled={locked}
      onClick={() => setPanel('参考视频')}
      className={cn(
        'flex shrink-0 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line bg-tool-fill text-soft hover:bg-secondary',
        large ? 'min-h-28 flex-1' : 'size-16 sm:size-24',
      )}
    >
      <Video className="size-3.5" />
      {video ? '已选视频' : label}
    </button>
  )
  const projectSettings = btn('项目设置', <Settings2 className="size-3.5" />, () =>
    setPanel('项目设置'),
  )
  const action = (label: string) => (
    <IconButton
      type="button"
      title={label}
      aria-label={label}
      disabled={!canProject}
      onClick={() => void create(undefined, undefined, true)}
      variant="brand"
      className="ml-auto size-8 shrink-0 rounded-full"
    >
      <ArrowUp />
    </IconButton>
  )
  const videoControls = (children: (submit: ReactNode, params: ReactNode) => ReactNode) => (
    <StudioVideoControls
      userId={userId}
      scopeId={scopeId}
      images={materials}
      video={video}
      prompt={marketing && !brief.trim() ? '' : videoPrompt}
      locked={busy || uploading || failedUpload}
      writable={writable}
      redraw={!marketing}
      onBusy={setSending}
      onReuse={reuse}
      onPrompt={adoptPrompt}
      onReference={changeVideo}
    >
      {children}
    </StudioVideoControls>
  )
  const drawMarketing = (submit: ReactNode, params: ReactNode) => (
    <MarketingComposer
      type={marketingType}
      onType={(next) => {
        if (next === marketingType || locked) return
        clearDraft()
        setMarketingType(next)
      }}
      {...materialProps}
      product={product}
      actor={actor}
      style={style}
      onStyle={(v) => changeStyle(v === '通用' ? undefined : v)}
      editor={prompt(
        marketingType === '视频生成'
          ? '请描述你想创作的营销视频'
          : marketingType === '图片生成'
            ? '请描述你想创作的商品图片'
            : '请描述你的营销需求',
      )}
      submit={submit}
      params={params}
      hasSources={!!general || (marketingType !== '图片生成' && !!video)}
      onSources={() => setPanel('参考内容')}
      onProject={() => setPanel('营销项目')}
    />
  )
  return (
    <div
      className={cn('grid w-full min-w-0 grid-cols-1 gap-9', marketing ? 'md:gap-6' : 'md:gap-12')}
    >
      <div
        ref={composer}
        className={cn(
          'mx-auto grid w-full min-w-0 grid-cols-1 gap-5 md:gap-7',
          marketing ? 'max-w-[1010px]' : 'max-w-[1000px]',
        )}
      >
        {marketing && <MarketingHero onPreview={setPreview} />}
        <h1 className="grid min-h-[38px] place-items-center text-center font-semibold">
          {marketing ? '营销工作室' : '和短剧 Agent 聊聊创作想法'}
        </h1>
        {marketing ? (
          <div className="grid gap-2 rounded-3xl border border-line bg-field/85 p-3 md:p-4">
            {marketingType === '视频生成' ? (
              videoControls(drawMarketing)
            ) : marketingType === '图片生成' ? (
              <StudioImageControls
                userId={userId}
                scopeId={scopeId}
                images={materials}
                prompt={brief.trim() ? videoPrompt : ''}
                locked={busy || uploading || failedUpload}
                writable={writable}
                onBusy={setSending}
                onReuse={(v) => reusePrompt(v.task.prompt, v.references)}
                onPrompt={adoptPrompt}
                onReference={(a) => reference.replace([a])}
              >
                {drawMarketing}
              </StudioImageControls>
            ) : (
              drawMarketing(
                <Button
                  variant="generate"
                  disabled={!canProject || (agentKind === 'commerce-drama' && !productImage)}
                  onClick={() => void create(undefined, agentKind, true)}
                  className="min-h-10 min-w-16 rounded-xl sm:w-24"
                >
                  开始创作
                </Button>,
                null,
              )
            )}
          </div>
        ) : (
          <Tabs
            value={mode}
            onValueChange={(value) => {
              const selected = dramaModes.find(([id]) => id === value)
              if (selected) switchMode(selected[0])
            }}
            variant="segment"
            className="overflow-hidden rounded-3xl border border-line bg-card"
          >
            <div className="flex min-w-0 items-center bg-field">
              <TabsList
                aria-label="短剧创作方式"
                wrapperClassName="w-4/5 min-w-0 flex-1"
                className="min-w-full gap-0 rounded-none bg-transparent p-0"
              >
                {dramaModes.map(([id, label, Icon]) => (
                  <TabsTrigger
                    key={id}
                    value={id}
                    disabled={busy || uploading || sending}
                    icon={<Icon className="size-3.5" />}
                    wrapperClassName="flex-1"
                    className="h-9 min-h-9 w-full rounded-none px-3"
                    indicatorClassName="rounded-t-xl bg-card"
                  >
                    {label}
                  </TabsTrigger>
                ))}
              </TabsList>
              <div className="flex min-w-0 shrink-0 justify-center md:w-1/5">
                {btn(
                  '短剧画布',
                  <>
                    <LayoutDashboard className="size-3.5" />
                    短剧画布
                  </>,
                  () => setPanel('短剧画布'),
                )}
              </div>
            </div>
            <TabsContent
              value={mode}
              className="mt-0 grid gap-3 rounded-none bg-linear-to-b from-card to-field p-4"
            >
              {mode === 'redraw' ? (
                videoControls((submit, params) => (
                  <>
                    <div className="flex min-h-[170px] gap-3">
                      {videoSlot('上传视频', true)}
                      {prompt('补充转绘要求')}
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {btn('风格', opts.style ?? '风格', () => setPanel('风格库'))}
                      <ChoiceChip
                        label="目标地区"
                        value={opts.region}
                        values={['中国市场', '海外市场']}
                        onChange={(region) => patch({ region })}
                        disabled={locked}
                      />
                      {params}
                      {submit}
                    </div>
                  </>
                ))
              ) : (
                <>
                  <div className="flex min-h-[166px] min-w-0 flex-wrap gap-2 md:min-h-[190px] md:flex-nowrap">
                    {mode === 'idea' && (
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => setPanel('参考内容')}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault()
                          if (locked) return
                          const file = e.dataTransfer.files[0]
                          if (!file) return
                          if (file.type.startsWith('image/')) reference.addFiles([file])
                          else if (file.type.startsWith('video/')) void upload.upload(file)
                          else void importText(file)
                        }}
                        className="flex min-h-20 w-full shrink-0 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-line bg-tool-fill text-soft md:w-[224px]"
                      >
                        <span className="grid size-8 place-items-center rounded-full bg-secondary">
                          <Plus className="size-3.5" />
                        </span>
                        {hasIdeaSource ? '已添加参考内容' : '上传小说 / 参考图 / 视频 / 链接'}
                      </button>
                    )}
                    {mode === 'commerce-drama' && (
                      <div className="flex gap-2">
                        {videoSlot('复刻视频')}
                        <StudioMaterial {...materialProps} label="商品" refs={product} />
                        <StudioMaterial {...materialProps} label="角色" refs={actor} />
                      </div>
                    )}
                    {mode === 'script' && !paste && !brief ? (
                      <div
                        className="flex flex-1 flex-wrap items-center justify-center gap-2 rounded-xl border border-dashed border-line"
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => {
                          e.preventDefault()
                          void importText(e.dataTransfer.files[0])
                        }}
                      >
                        <Button
                          variant="secondary"
                          disabled={locked}
                          onClick={() => doc.current?.click()}
                        >
                          <FileUp className="size-3.5" />
                          上传剧本
                        </Button>
                        <Button
                          variant="ghost"
                          disabled={locked}
                          onClick={() => {
                            setPaste(true)
                            requestAnimationFrame(() => promptRef.current?.focus())
                          }}
                        >
                          粘贴文本
                        </Button>
                      </div>
                    ) : (
                      prompt(
                        mode === 'script'
                          ? '粘贴剧本正文'
                          : mode === 'idea'
                            ? '描述你的故事想法，或从一个选题开始'
                            : '描述商品卖点、角色和剧情',
                      )
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {mode === 'script' && (paste || brief) && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="重新上传剧本"
                        disabled={locked}
                        onClick={() => doc.current?.click()}
                      >
                        <FileUp className="size-3.5" />
                      </Button>
                    )}
                    {btn(
                      '风格',
                      <>
                        <Palette className="size-3.5" />
                        {opts.style ?? '风格'}
                      </>,
                      () => setPanel('风格库'),
                    )}
                    {mode === 'idea' &&
                      btn(
                        '题材',
                        opts.topics?.length ? '题材 · ' + opts.topics.length : '题材',
                        () => setPanel('题材'),
                      )}
                    {mode === 'idea' &&
                      btn(
                        '选题库',
                        <>
                          <BookOpen className="size-3.5" />
                          选题库
                        </>,
                        () => setPanel('选题库'),
                      )}
                    {mode === 'commerce-drama' && (
                      <>
                        <ChoiceChip
                          label="创意"
                          value={opts.concept}
                          values={['生活反转', '情景喜剧', '商品实测']}
                          onChange={(concept) => patch({ concept })}
                          disabled={locked}
                        />
                        <ChoiceChip
                          label="偏好"
                          value={opts.preference}
                          values={['剧情优先', '突出商品', '角色对白']}
                          onChange={(preference) => patch({ preference })}
                          disabled={locked}
                        />
                      </>
                    )}
                    {mode === 'commerce-drama' && (
                      <ChoiceChip
                        label="Hook"
                        disabled={locked}
                        value={opts.hook}
                        values={['抛出问题', '反转开场', '场景冲突']}
                        onChange={(hook) => patch({ hook })}
                      />
                    )}
                    <ChoiceChip
                      label="比例"
                      value={opts.ratio}
                      values={['21:9', '16:9', '4:3', '1:1', '3:4', '9:16']}
                      disabled={locked}
                      onChange={(ratio) => patch({ ratio })}
                    />
                    {mode === 'idea' && (
                      <>
                        <ChoiceChip
                          label="目标地区"
                          disabled={locked}
                          value={opts.region}
                          values={['中国市场', '海外市场']}
                          onChange={(region) => patch({ region })}
                        />
                        <ChoiceChip
                          label="集数"
                          disabled={locked}
                          value={opts.episodes}
                          values={['1', '3', '5', '10', '20']}
                          onChange={(episodes) => patch({ episodes })}
                        />
                      </>
                    )}
                    {projectSettings}
                    {action('开始创作')}
                  </div>
                </>
              )}
            </TabsContent>
          </Tabs>
        )}
        {input}
        <FormError>{error}</FormError>
        {!writable && <span className="text-soft">只读</span>}
        {[product, actor, reference].map((r, i) => (
          <MaterialErrors key={i} refs={r} />
        ))}
      </div>
      {marketing ? (
        <MarketingTools
          scopeId={scopeId}
          disabled={locked}
          useProduct={!!productImage}
          onProduct={(tool) => void create(tool)}
        />
      ) : (
        <section aria-label="亮点功能" className="grid gap-3 sm:grid-cols-[1fr_2fr]">
          <button
            type="button"
            onClick={() => setPanel('选题库')}
            className="relative min-h-32 overflow-hidden rounded-2xl text-left"
          >
            <img
              alt=""
              className="absolute inset-0 size-full object-cover"
              src={studioCover('mm-novel-to-drama-production')}
            />
            <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/80 to-transparent p-4 pt-8 text-white">
              剧本选题库
            </span>
          </button>
          <div className="grid grid-cols-2 gap-2">
            {[
              ['上传剧本', 'mm-short-drama-series-writer'],
              ['剧本创作', 'mm-short-drama-screenwriter'],
              ['短剧画布', 'drama-station'],
              ['视频转绘', 'mm-half-narrated-2d-short-drama'],
            ].map(([label, cover]) => (
              <button
                key={label}
                type="button"
                disabled={locked}
                onClick={() => {
                  if (label === '短剧画布') setPanel('短剧画布')
                  else {
                    switchMode(
                      label === '上传剧本' ? 'script' : label === '剧本创作' ? 'idea' : 'redraw',
                    )
                    composer.current?.scrollIntoView({ block: 'center' })
                  }
                }}
                className="flex min-h-20 items-center gap-3 overflow-hidden rounded-2xl bg-card text-left hover:bg-field"
              >
                <img alt="" className="h-20 w-2/5 object-cover" src={studioCover(cover)} />
                {label}
              </button>
            ))}
          </div>
        </section>
      )}
      {!marketing && recent}
      <StudioGallery studio={studio} onPreview={setPreview} />
      {marketing && recent}
      <CreationDialog
        title={panel ?? ''}
        open={!!panel}
        onOpenChange={(o) => {
          if (!o && !uploading) setPanel(undefined)
        }}
      >
        {panel === '风格库' && (
          <StyleGrid
            value={opts.style}
            onPick={(style) => {
              patch({ style })
              setPanel(undefined)
            }}
          />
        )}
        {panel === '题材' && (
          <>
            <TopicGrid value={opts.topics ?? []} onChange={(topics) => patch({ topics })} />
            <Button onClick={() => setPanel(undefined)}>完成</Button>
          </>
        )}
        {panel === '选题库' && (
          <div className="grid grid-cols-2 gap-3">
            {dramaPresets.map((p) => (
              <button
                type="button"
                key={p.title}
                onClick={() => {
                  setPanel(undefined)
                  setPreview(p)
                }}
                className="overflow-hidden rounded-xl bg-field text-left"
              >
                <img
                  alt=""
                  className="aspect-video w-full object-cover"
                  src={studioCover(p.cover)}
                />
                <span className="block p-2">{p.title}</span>
              </button>
            ))}
          </div>
        )}
        {panel === '项目设置' && (
          <>
            <Input
              aria-label="项目名称"
              placeholder="项目名称"
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <Button onClick={() => setPanel(undefined)}>完成</Button>
          </>
        )}
        {panel === '短剧画布' && (
          <>
            {recent}
            <Button
              onClick={() => {
                switchMode('idea')
                requestAnimationFrame(() => promptRef.current?.focus())
              }}
            >
              创作新短剧
            </Button>
          </>
        )}
        {panel === '营销项目' && (
          <>
            <ChoiceChip
              label="创作技能"
              disabled={locked}
              value={agentKind === 'marketing' ? '营销策划' : '电商短剧'}
              values={['营销策划', '电商短剧']}
              onChange={(v) => setAgentKind(v === '营销策划' ? 'marketing' : 'commerce-drama')}
            />
            <Input
              aria-label="项目名称"
              placeholder="项目名称"
              value={name}
              maxLength={120}
              onChange={(e) => setName(e.target.value)}
            />
            <Button onClick={() => setPanel(undefined)}>完成</Button>
            <FormError>{error}</FormError>
          </>
        )}
        {(panel === '参考内容' || panel === '参考视频') && (
          <>
            {panel === '参考内容' && (
              <div className="flex flex-wrap items-center gap-3">
                <StudioMaterial {...materialProps} refs={reference} label="参考图" />
                {marketing && marketingType === 'Agent 模式' && (
                  <>
                    <StudioMaterial {...materialProps} refs={product} label="商品" />
                    <StudioMaterial {...materialProps} refs={actor} label="角色" />
                  </>
                )}
                {mode === 'idea' && (
                  <Button
                    disabled={locked}
                    variant="secondary"
                    onClick={() => doc.current?.click()}
                  >
                    <Paperclip className="size-3.5" />
                    导入文本
                  </Button>
                )}
              </div>
            )}
            {mode === 'idea' && (
              <label className="grid gap-2">
                参考链接
                <Input
                  type="url"
                  value={sourceLink}
                  maxLength={2000}
                  onChange={(e) => setSourceLink(e.target.value)}
                  disabled={locked}
                />
              </label>
            )}
            {mode === 'idea' && novel && (
              <div className="flex items-center justify-between gap-2">
                <span className="truncate">{filename}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setNovel('')
                    setFiles((old) => ({ ...old, idea: undefined }))
                  }}
                >
                  移除文本
                </Button>
              </div>
            )}
            {(!marketing || marketingType !== '图片生成') && (
              <VideoInput
                asset={video}
                userId={userId}
                scopeId={scopeId}
                upload={upload}
                onChange={changeVideo}
                disabled={busy || !writable}
                label="参考视频"
              />
            )}
            <Button disabled={uploading} onClick={() => setPanel(undefined)}>
              完成
            </Button>
          </>
        )}
      </CreationDialog>
      <CreationDialog
        title={preview?.title ?? '模板预览'}
        open={!!preview}
        onOpenChange={(o) => !o && setPreview(undefined)}
      >
        {preview && (
          <>
            <img
              alt={preview.title}
              src={studioCover(preview.cover)}
              className="max-h-[40vh] w-full rounded-2xl object-cover"
            />
            <p>{preview.prompt}</p>
            <Button disabled={locked} onClick={() => void apply(preview)}>
              使用模板
            </Button>
          </>
        )}
      </CreationDialog>
    </div>
  )
}
