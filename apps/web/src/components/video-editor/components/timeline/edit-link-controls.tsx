import { useState } from 'react'
import {
  AudioLines,
  Captions,
  ChevronDown,
  Link2,
  Magnet,
  Palette,
  PictureInPicture2,
  Type,
} from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import { cn } from '@opengencanvas/ui/lib/utils'
import { EditIconButton } from '../controls/edit-icon-button'
import { linkedKinds } from '../../utils/linked-tracks'
import { useI18n } from '../../video-editor-context'
import type { useVideoEditor } from '../../hooks/use-video-editor'

const icons = {
  overlay: [PictureInPicture2, 'text-emerald-400'],
  audio: [AudioLines, 'text-cyan-100'],
  text: [Type, 'text-blue-300'],
  subtitles: [Captions, 'text-muted-foreground'],
  color: [Palette, 'text-purple-200'],
} as const

export function EditLinkControls({
  session,
  disabled,
}: {
  session: ReturnType<typeof useVideoEditor>
  disabled: boolean
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(session.linked)
  const empty = !linkedKinds.some((kind) => draft[kind])
  return (
    <>
      <EditIconButton
        icon={Magnet}
        label="mainMagnet"
        active={!session.doc.freeMain}
        disabled={disabled}
        onClick={() => session.commit({ ...session.doc, freeMain: !session.doc.freeMain })}
      />
      <div
        className={cn('flex shrink-0 items-center rounded-lg', session.linking && 'bg-secondary')}
      >
        <EditIconButton
          icon={Link2}
          label="linkMain"
          className="rounded-r-sm"
          active={session.linking}
          disabled={disabled}
          onClick={() => session.setLinking(!session.linking)}
        />
        <DropdownMenu
          modal={false}
          open={open}
          onOpenChange={(v) => {
            if (v) setDraft(session.linked)
            setOpen(v)
          }}
        >
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-6 shrink-0 rounded-l-sm"
              disabled={disabled}
              aria-label={t('videoEditor.linkSettings')}
            >
              <ChevronDown className={cn('size-4', open && 'rotate-180')} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            align="end"
            sideOffset={12}
            aria-label={t('videoEditor.linkTitle')}
            className="video-editor w-[min(352px,calc(100vw-24px))] border-0 bg-surface-raised p-0 text-[0.8125rem]/5 text-foreground"
          >
            <header className="space-y-0.5 px-4 py-3">
              <h3 className="font-medium">{t('videoEditor.linkTitle')}</h3>
              <p className="text-muted-foreground">{t('videoEditor.linkDescription')}</p>
            </header>
            <div className="mx-auto flex max-w-[304px] justify-between px-3 py-6">
              {linkedKinds.map((kind) => {
                const [Icon, color] = icons[kind]
                const name = t('videoEditor.' + (kind === 'color' ? 'linkColor' : kind))
                return (
                  <DropdownMenuItem
                    key={kind}
                    role="menuitemcheckbox"
                    aria-checked={draft[kind]}
                    title={name}
                    className={cn(
                      'group w-10 flex-col gap-1 p-0 text-xs text-muted-foreground focus:bg-transparent focus:text-foreground',
                      draft[kind] && 'text-foreground',
                    )}
                    onSelect={(e) => {
                      e.preventDefault()
                      setDraft((current) => ({
                        ...current,
                        [kind]: !current[kind],
                      }))
                    }}
                  >
                    <span
                      className={cn(
                        'grid size-10 place-items-center rounded-xl border border-border group-focus:border-foreground',
                        draft[kind] && 'border-foreground',
                      )}
                    >
                      <span className="grid size-8 place-items-center rounded-lg bg-field group-hover:bg-surface-hover">
                        <Icon className={cn('size-5!', color)} />
                      </span>
                    </span>
                    <span className="max-w-full truncate">{name}</span>
                  </DropdownMenuItem>
                )
              })}
            </div>
            {empty && (
              <p role="alert" className="px-4 text-xs text-error">
                {t('videoEditor.linkRequired')}
              </p>
            )}
            <footer className="flex gap-2 p-3">
              <DropdownMenuItem className="h-8 flex-1 justify-center bg-field text-foreground focus:bg-surface-hover">
                {t('videoEditor.cancel')}
              </DropdownMenuItem>
              <DropdownMenuItem
                className="h-8 flex-1 justify-center bg-foreground text-background focus:bg-foreground/90 focus:text-background"
                disabled={disabled || empty}
                onSelect={() => session.setLinked(draft)}
              >
                {t('videoEditor.linkConfirm')}
              </DropdownMenuItem>
            </footer>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  )
}
