import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from '@/components/video-editor/components/controls/tabs'
import { EDIT_TRANSITIONS } from '../../types'
import { TransitionTile } from './transition-tile'
import type { TransitionEditing } from '../../hooks/use-transition-editing'
import { useI18n } from '../../video-editor-context'

export function TransitionSidebar({ editing, zoom }: { editing: TransitionEditing; zoom: number }) {
  const { t } = useI18n()
  const title = t('videoEditor.transition')
  return (
    <Tabs
      data-video-editor-controls
      onKeyDown={(event) => {
        // 卡片获得焦点后，删除键不能误删时间线上仍然选中的素材。
        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault()
          event.stopPropagation()
        }
      }}
      defaultValue="library"
      variant="underline"
      className="edit-transition-panel flex min-h-0 flex-1 flex-col bg-surface antialiased"
    >
      <TabsList aria-label={title} className="h-11 shrink-0 border-border px-4">
        <TabsTrigger
          value="library"
          indicatorClassName="bottom-0 bg-white"
          className="min-h-[43px] px-[7px] py-0 text-[0.8125rem] text-foreground"
        >
          {title}
        </TabsTrigger>
      </TabsList>
      <TabsContent
        value="library"
        className="mt-0 min-h-0 flex-1 overflow-auto overscroll-contain pt-2"
      >
        <div
          role="group"
          aria-label={t('videoEditor.transitionTypes')}
          className="grid grid-cols-[repeat(auto-fill,minmax(min(163px,calc(50%_-_6px)),1fr))] gap-x-3 gap-y-4 p-3"
        >
          {EDIT_TRANSITIONS.map((kind) => (
            <TransitionTile
              key={kind}
              kind={kind}
              zoom={zoom}
              disabled={editing.disabled}
              onSelect={() => editing.apply(kind, true)}
              onAdd={() => editing.apply(kind, false)}
            />
          ))}
        </div>
      </TabsContent>
    </Tabs>
  )
}
