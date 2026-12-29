import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { VideoInput } from '@/components/media/references/video-input'
import { useVideoInput } from '@/lib/media/hooks/use-video-input'
import { translationLanguages } from '@/lib/image-tool/dedicated-tools'
import type { VideoAsset } from '@/types/video-tool'
import { prepareVideoToolCanvas } from '@/services/api/image-tool-canvas'
import { getAgentCatalog, getCreativeSkills } from '@/pages/agent/services/agent'
import { agentProjectDraftKey } from '@/pages/agent/session/project-draft'
import { catalogMessages as copy, utilityNames } from '@/i18n/messages/tool-catalog'
import { useWritableSpace, type UtilityProps } from '../use-writable-space'
import { dubbingSkill, readSubtitle, translationDraft } from './translation'

type Props = UtilityProps & { setBusy: (value: boolean) => void }
export function TranslationForm(props: Props) {
  if (props.scopeId !== `personal:${props.userId}`)
    return (
      <>
        <p>{copy.personalOnly}</p>
        <Link
          className="underline underline-offset-4"
          to="/ai-tools"
          search={{
            category: props.category,
            utility: 'video-translate',
            scopeId: `personal:${props.userId}`,
          }}
        >
          {copy.personal}
        </Link>
      </>
    )
  return <PersonalTranslation {...props} />
}

function PersonalTranslation({ userId, scopeId, setBusy }: Props) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const access = useWritableSpace({ scopeId, userId })
  const models = useQuery({
    queryKey: ['agent-models', userId],
    queryFn: getAgentCatalog,
    retry: false,
  })
  const skills = useQuery({
    queryKey: ['creative-skills', userId],
    queryFn: getCreativeSkills,
    retry: false,
  })
  const model = models.data?.available ? models.data.models[0] : undefined
  const skill = skills.data?.skills.find((item) => item.id === dubbingSkill)
  const [asset, setAsset] = useState<VideoAsset>()
  const [targets, setTargets] = useState<string[]>([])
  const [voice, setVoice] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [subtitle, setSubtitle] = useState<{ name: string; text: string }>()
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const [pending, setPending] = useState(false)
  const launch = useRef<ReturnType<typeof prepareVideoToolCanvas>>(undefined)
  const change = (next?: VideoAsset) => {
    launch.current = undefined
    setAsset(next)
    setError('')
  }
  const upload = useVideoInput(scopeId, change)
  const blocked =
    access.error ||
    models.error?.message ||
    skills.error?.message ||
    (models.isSuccess && !model
      ? copy.noModel
      : skills.isSuccess && !skill
        ? copy.unavailableSkill
        : '')
  const locked = pending || reading || upload.busy
  async function start() {
    if (locked || blocked || !model || !skill || !asset || !targets.length || !access.writable)
      return
    setBusy(true)
    setPending(true)
    setError('')
    try {
      if (asset.byteSize > 64 * 1024 * 1024 || (asset.scopeId && asset.scopeId !== scopeId))
        throw new Error(copy.invalidVideo)
      const draft = translationDraft(asset.id, targets, voice, subtitle?.text ?? '', model, skill)
      launch.current ??= prepareVideoToolCanvas(scopeId, utilityNames['video-translate'], asset)
      const { canvasId, nodeId } = await launch.current()
      sessionStorage.setItem(agentProjectDraftKey(userId, canvasId), JSON.stringify(draft))
      void client.invalidateQueries({ queryKey: ['canvases', userId, scopeId] })
      await navigate({
        to: '/canvas/$canvasId',
        params: { canvasId },
        search: { fromWorkbench: 'agent', node: nodeId },
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : copy.failed)
    } finally {
      setBusy(false)
      setPending(false)
    }
  }
  async function loadSubtitle(file: File) {
    setReading(true)
    setError('')
    setSubtitle(undefined)
    try {
      setSubtitle({ name: file.name, text: await readSubtitle(file) })
    } catch {
      setError(copy.badSub)
    } finally {
      setReading(false)
    }
  }
  return (
    <>
      <div className="grid items-start gap-5 sm:grid-cols-2">
        <VideoInput
          userId={userId}
          scopeId={scopeId}
          asset={asset}
          onChange={change}
          upload={upload}
          label={copy.video}
          entry
          disabled={!access.writable || !!blocked || pending}
        />
        <fieldset className="space-y-3" disabled={locked}>
          <legend className="mb-3 font-medium">{copy.languages}</legend>
          <div className="grid grid-cols-2 gap-2.5">
            {translationLanguages
              .filter((lang, i) => expanded || i < 9 || targets.includes(lang))
              .map((lang) => (
                <label key={lang} className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-primary"
                    checked={targets.includes(lang)}
                    onChange={(e) =>
                      setTargets(
                        e.target.checked ? [...targets, lang] : targets.filter((t) => t !== lang),
                      )
                    }
                  />
                  {lang}
                </label>
              ))}
            <button
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}
              className="text-left text-soft hover:text-foreground"
            >
              {expanded ? copy.less : copy.more}
            </button>
          </div>
          <label className="flex items-center gap-2 border-t border-line pt-3">
            <input
              className="size-4 accent-primary"
              type="checkbox"
              checked={voice}
              onChange={(e) => setVoice(e.target.checked)}
            />
            {copy.voice}
          </label>
          {subtitle ? (
            <div className="flex gap-2">
              <span className="min-w-0 flex-1 truncate">{subtitle.name}</span>
              <button type="button" onClick={() => setSubtitle(undefined)}>
                {copy.removeSub}
              </button>
            </div>
          ) : (
            <label className="block cursor-pointer text-soft underline underline-offset-4 focus-within:outline">
              {copy.subtitle}
              <input
                className="sr-only"
                type="file"
                accept=".srt,.vtt"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) void loadSubtitle(file)
                }}
              />
            </label>
          )}
        </fieldset>
      </div>
      <p className="leading-6 text-soft">{copy.translateHint}</p>
      <FormError>{error}</FormError>
      {blocked && (
        <p role="alert" className="text-sm text-destructive">
          {blocked}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        {blocked && (
          <Button
            variant="secondary"
            onClick={() =>
              void client
                .invalidateQueries({ queryKey: ['teams', userId] })
                .then(() => Promise.all([models.refetch(), skills.refetch()]))
            }
          >
            {copy.retry}
          </Button>
        )}
        <Button
          disabled={
            locked || !!blocked || !access.writable || !asset || !targets.length || !model || !skill
          }
          onClick={() => void start()}
        >
          {pending ? copy.working : copy.submit}
        </Button>
      </div>
    </>
  )
}
