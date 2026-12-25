import { useContext, type ReactNode } from 'react'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from '@/components/video-editor/components/controls/context-menu'
import { ClipActionsContext, useI18n } from '../../video-editor-context'
import {
  clipDuration,
  duplicateClip,
  moveVideo,
  normalizeEdit,
  splitClip,
} from '../../utils/timeline'
import type { EditClip, VideoEditDocument } from '../../types'

export function ClipContextMenu({
  children,
  clip,
  doc,
  time,
  disabled,
  onCommit,
  onSelect,
}: {
  children: ReactNode
  clip: EditClip
  doc: VideoEditDocument
  time: number
  disabled: boolean
  onCommit: (doc: VideoEditDocument) => void
  onSelect: (id: string) => void
}) {
  const { t } = useI18n()
  const actions = useContext(ClipActionsContext)
  const multi = actions && actions.selectedIds.length > 1 && actions.selectedIds.includes(clip.id)
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+'
  const update = (next: EditClip) =>
    onCommit({
      ...doc,
      clips: doc.clips.map((c) => (c.id === clip.id ? next : c)),
    })
  return (
    <ContextMenu>
      <ContextMenuTrigger
        asChild
        disabled={disabled}
        onContextMenu={() => {
          if (!multi) onSelect(clip.id)
        }}
      >
        {children}
      </ContextMenuTrigger>
      <ContextMenuContent className="video-editor z-[1610]">
        {actions && (
          <>
            <ContextMenuItem onSelect={() => actions.copyClip(clip)}>
              {t('videoEditor.copyClip')}
              <ContextMenuShortcut>{mod}C</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem onSelect={() => actions.copyClip(clip, true)}>
              {t('videoEditor.cutClip')}
              <ContextMenuShortcut>{mod}X</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem disabled={!actions.canPaste} onSelect={() => actions.pasteClip()}>
              {t('videoEditor.pasteClip')}
              <ContextMenuShortcut>{mod}V</ContextMenuShortcut>
            </ContextMenuItem>
            {!multi && clip.kind === 'video' && (
              <ContextMenuItem onSelect={() => actions.pasteClip(time, true, clip)}>
                {t('videoEditor.addOverlay')}
              </ContextMenuItem>
            )}
            <ContextMenuSeparator />
          </>
        )}
        {!multi && (
          <>
            {clip.kind === 'video' &&
              clip.source.kind === 'video' &&
              actions?.supportsAudioSeparation && (
                <ContextMenuItem
                  disabled={!actions.canSeparateAudio && !actions.canRestoreAudio}
                  onSelect={() => void actions.toggleAudioSeparation()}
                >
                  {t(
                    actions.canRestoreAudio
                      ? 'videoEditor.restoreAudio'
                      : 'videoEditor.separateAudio',
                  )}
                  <ContextMenuShortcut>{mod}⇧S</ContextMenuShortcut>
                </ContextMenuItem>
              )}
            <ContextMenuItem
              disabled={time <= clip.start || time >= clip.start + clipDuration(clip)}
              onSelect={() => onCommit(splitClip(doc, clip.id, time, crypto.randomUUID()))}
            >
              {t('videoEditor.split')}
              <ContextMenuShortcut>{mod}B</ContextMenuShortcut>
            </ContextMenuItem>
            <ContextMenuItem
              onSelect={() => {
                const id = crypto.randomUUID()
                const next = duplicateClip(doc, clip.id, id)
                if (next === doc) return
                onCommit(next)
                onSelect(id)
              }}
            >
              {t('videoEditor.duplicate')}
            </ContextMenuItem>
            {clip.kind !== 'text' && clip.source.kind !== 'image' && (
              <ContextMenuItem onSelect={() => update({ ...clip, muted: !clip.muted })}>
                {t(clip.muted ? 'videoEditor.unmute' : 'videoEditor.mute')}
              </ContextMenuItem>
            )}
            {clip.kind === 'video' && !clip.overlay && (
              <>
                <ContextMenuItem onSelect={() => onCommit(moveVideo(doc, clip.id, -1))}>
                  {t('videoEditor.earlier')}
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => onCommit(moveVideo(doc, clip.id, 1))}>
                  {t('videoEditor.later')}
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => update({ ...clip, transform: undefined })}>
                  {t('videoEditor.resetTransform')}
                </ContextMenuItem>
              </>
            )}
            <ContextMenuSeparator />
          </>
        )}
        <ContextMenuItem
          variant="destructive"
          onSelect={() =>
            actions
              ? actions.removeClips(clip)
              : onCommit(
                  normalizeEdit({
                    ...doc,
                    clips: doc.clips.filter((c) => c.id !== clip.id),
                  }),
                )
          }
        >
          {t('videoEditor.delete')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}
