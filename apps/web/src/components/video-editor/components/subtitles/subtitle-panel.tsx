import { SubtitleSetup } from './subtitle-setup'
import type { TitleStyle } from '../../utils/text-preset-styles'
import { nextTextSlot, textInsertEnd } from '../../utils/text-tracks'
import { useState } from 'react'
import { Input } from '@opengencanvas/ui/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/video-editor/components/controls/select'
import { Plus, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { SubtitleCueRow } from './subtitle-cue-row'
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from '@/components/video-editor/components/controls/tabs'
import { EditIconButton } from '../controls/edit-icon-button'
import { TextStyleControls } from '../text/text-style-controls'
import { useI18n } from '../../video-editor-context'
import {
  applyTextStyle,
  createSubtitle,
  isSubtitle,
  MAX_SUBTITLES,
  subtitleTrackId,
} from '../../utils/subtitles'
import { MIN_CLIP_DURATION, projectSize } from '../../utils/timeline'
import type { useVideoEditor } from '../../hooks/use-video-editor'

export function SubtitlePanel({
  session,
  onClose,
  onAddTrack,
}: {
  session: ReturnType<typeof useVideoEditor>
  onClose: () => void
  onAddTrack?: (text: string, style: TitleStyle) => void
}) {
  const { t } = useI18n()
  const { doc, selected } = session
  const [tab, setTab] = useState('cues')
  const [creating, setCreating] = useState(false)
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState<string>()
  const tracks = [...new Set(doc.clips.filter(isSubtitle).map(subtitleTrackId))]
  const allCues = doc.clips.filter(isSubtitle).sort((a, b) => a.start - b.start)
  const active = allCues.find((cue) => cue.id === selected) ?? allCues[0]
  const cues = allCues.filter((cue) => !active || subtitleTrackId(cue) === subtitleTrackId(active))
  const matches = cues
    .map((cue, index) => ({ cue, index }))
    .filter(
      ({ cue }) =>
        editing === cue.id || cue.text.toLowerCase().includes(search.trim().toLowerCase()),
    )
  const duration = textInsertEnd(doc, session.time)
  const size = projectSize(doc)
  const disabled = Boolean(session.busy) || session.readOnly
  const select = (id: string) => {
    session.setSelected(id)
    session.stop()
    const cue = allCues.find((item) => item.id === id)
    if (cue) session.setTime(Math.min(cue.start, duration))
  }
  const insert = (at: number, until: number, template = active) => {
    const cue = createSubtitle(
      crypto.randomUUID(),
      t('videoEditor.defaultSubtitle'),
      at,
      Math.min(3, until - at),
      template,
    )
    session.commit({ ...doc, clips: [...doc.clips, cue] })
    session.setSelected(cue.id)
    session.setTime(at)
    setSearch('')
  }
  const { start, end, available } = nextTextSlot(cues, session.time, duration)
  const canAdd = available && allCues.length < MAX_SUBTITLES
  const setup = onAddTrack && (!active || creating)
  const header = (
    <header className="flex h-11 shrink-0 items-center justify-between gap-1 border-b border-border px-4">
      <TabsList aria-label={t('videoEditor.subtitleSettings')} className="gap-4 border-0">
        <TabsTrigger
          value="cues"
          indicatorClassName="bottom-0 bg-white"
          className="min-h-[43px] px-[7px] py-0 text-[0.8125rem] font-normal text-muted-foreground aria-selected:font-medium aria-selected:text-foreground"
        >
          {t(onAddTrack ? 'videoEditor.subtitles' : 'videoEditor.subtitleList')}
        </TabsTrigger>
        <TabsTrigger
          value="style"
          disabled={Boolean(setup)}
          indicatorClassName="bottom-0 bg-white"
          className="min-h-[43px] px-[7px] py-0 text-[0.8125rem] font-normal text-muted-foreground aria-selected:font-medium aria-selected:text-foreground"
        >
          {t(onAddTrack ? 'videoEditor.subtitleStyleTab' : 'videoEditor.subtitleStyle')}
        </TabsTrigger>
      </TabsList>
      {setup && active ? (
        <Button variant="ghost" size="sm" onClick={() => setCreating(false)}>
          {t('videoEditor.cancel')}
        </Button>
      ) : (
        !onAddTrack && <EditIconButton label="closeProperties" icon={X} onClick={onClose} />
      )}
    </header>
  )
  if (setup && onAddTrack)
    return (
      <Tabs
        defaultValue="cues"
        variant="underline"
        className="edit-subtitles flex h-full min-h-0 flex-col bg-surface antialiased"
      >
        {header}
        <TabsContent value="cues" className="mt-0 min-h-0 flex-1">
          <SubtitleSetup
            disabled={disabled || allCues.length >= MAX_SUBTITLES}
            onCreate={(text, style) => {
              onAddTrack(text, style)
              setCreating(false)
              setSearch('')
            }}
          />
        </TabsContent>
      </Tabs>
    )
  return (
    <div className="edit-subtitles flex h-full min-h-0 flex-col bg-surface antialiased">
      <Tabs
        value={tab}
        onValueChange={setTab}
        variant="underline"
        className="flex min-h-0 flex-1 flex-col"
      >
        {header}
        {tracks.length > 1 && active && (
          <div className="shrink-0 px-3 pt-2">
            <Select
              value={subtitleTrackId(active)}
              onValueChange={(track) => {
                setSearch('')
                const first = allCues.find((cue) => subtitleTrackId(cue) === track)
                if (first) select(first.id)
              }}
            >
              <SelectTrigger aria-label={t('videoEditor.chooseSubtitleTrack')} className="h-8">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {tracks.map((track, index) => (
                  <SelectItem key={track} value={track}>
                    {t('videoEditor.subtitleTrackIndex', { index: index + 1 })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        <TabsContent value="cues" className="mt-0 min-h-0 flex-1 overflow-auto p-3">
          <div className="flex flex-col gap-3">
            <div className="flex gap-2">
              {onAddTrack && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={disabled || allCues.length >= MAX_SUBTITLES}
                  onClick={() => {
                    setSearch('')
                    setCreating(true)
                  }}
                >
                  {t('videoEditor.addSubtitleTrack')}
                </Button>
              )}
              <Button
                variant="ghost"
                disabled={disabled || !canAdd}
                className="h-8 min-w-0 flex-1 bg-field"
                onClick={() => insert(start, end)}
              >
                <Plus className="size-4" />
                {t('videoEditor.addSubtitle')}
              </Button>
            </div>
            {cues.length > 0 && (
              <Input
                type="search"
                aria-label={t('videoEditor.searchSubtitles')}
                placeholder={t('videoEditor.searchSubtitles')}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            )}
            {cues.length > 0 && !matches.length && (
              <p className="py-6 text-center text-muted-foreground">{t('videoEditor.noMatches')}</p>
            )}
            {!cues.length && (
              <p className="py-6 text-center text-placeholder">{t('videoEditor.subtitleEmpty')}</p>
            )}
            {matches.map(({ cue, index }) => {
              const after = cue.start + cue.duration
              const until = Math.min(cues[index + 1]?.start ?? duration, duration)
              return (
                <SubtitleCueRow
                  key={cue.id}
                  cue={cue}
                  index={index}
                  duration={duration}
                  disabled={disabled}
                  selected={selected === cue.id}
                  canInsert={
                    allCues.length < MAX_SUBTITLES && until - after >= MIN_CLIP_DURATION - 1e-8
                  }
                  onInsert={() => insert(after, until, cue)}
                  onDelete={() => {
                    session.commit({
                      ...doc,
                      clips: doc.clips.filter((clip) => clip.id !== cue.id),
                    })
                    if (selected === cue.id)
                      session.setSelected(cues[index + 1]?.id ?? cues[index - 1]?.id ?? null)
                  }}
                  onSelect={() => select(cue.id)}
                  onChange={session.updateClip}
                  onEditing={(focused) => setEditing(focused ? cue.id : undefined)}
                />
              )
            })}
          </div>
        </TabsContent>
        <TabsContent value="style" className="mt-0 min-h-0 flex-1 overflow-hidden">
          <div className="flex h-full flex-col gap-2">
            {tab === 'style' && active ? (
              <TextStyleControls
                projectWidth={size.width}
                projectHeight={size.height}
                key={active.id}
                clip={active}
                disabled={disabled}
                onChange={session.updateClip}
                onApplyAll={
                  cues.length > 1
                    ? () => session.commit(applyTextStyle(doc, active, true))
                    : undefined
                }
              />
            ) : (
              <p className="py-6 text-center text-placeholder">{t('videoEditor.subtitleEmpty')}</p>
            )}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
