import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Boxes, MessageCircle } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { DirectorBottomToolbar } from '@/pages/canvas/director/components/workspace/bottom-toolbar'
import { DirectorInspector } from '@/pages/canvas/director/components/scene/inspector'
import {
  DirectorResourceRail,
  type DirectorResourceSection,
} from '@/pages/canvas/director/components/workspace/resource-rail'
import {
  DirectorOutputToolbar,
  type DirectorOutputProps,
} from '@/pages/canvas/director/components/export/output-toolbar'
import { DirectorPreviewMonitor } from '@/pages/canvas/director/components/export/preview-monitor'
import { DirectorViewport } from '@/pages/canvas/director/components/viewport/viewport'
import { DirectorViewSwitcher } from '@/pages/canvas/director/components/viewport/view-switcher'
import { DirectorTimelinePanel } from '@/pages/canvas/director/components/timeline/panel'
import { directorSkillPrefix } from '@/pages/canvas/director/components/conversation/scene-skills'
import { DirectorScenePrompt } from '@/pages/canvas/director/components/conversation/scene-prompt'
import { useDirectorObjectDeleteShortcut } from '@/pages/canvas/director/hooks/use-object-delete-shortcut'
import type { DirectorGenerationController } from '@/pages/canvas/director/hooks/use-director-generation'
import { useDirectorDeskSessionStore as session } from '@/pages/canvas/director/store/director-session'

export function DirectorDeskShell({
  generation,
  ...output
}: DirectorOutputProps & { generation: DirectorGenerationController }) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null)
  const [resources, setResources] = useState<DirectorResourceSection | null>(null)
  const [split, setSplit] = useState(false)
  const editing = session((s) => s.viewMode !== 'camera' && !s.videoExporting)
  const cameraLayout = session((s) =>
    s.videoFrame
      ? s.videoFrame.cameraId !== 'director' && !s.videoFrame.followTimeline
      : s.viewMode === 'camera',
  )
  const [inspector, setInspector] = useState(false)
  const [width, setWidth] = useState(310)
  const [paths, setPaths] = useState(false)
  const gesture = useRef<{ width: number; x: number } | null>(null)
  const chatTrigger = useRef<HTMLButtonElement>(null)
  const picker = session((s) => s.cameraPathPickerOpen)
  const { setChatOpen, chatOpen } = generation
  const propertyOpen = inspector || picker
  const assistantOpen = chatOpen && !propertyOpen
  const panelOpen = propertyOpen || assistantOpen
  useDirectorObjectDeleteShortcut()
  useEffect(() => {
    return () => setChatOpen(false)
  }, [setChatOpen])
  const toggleInspector = () => {
    session.getState().setCameraPathPickerOpen(false)
    setInspector(!propertyOpen)
  }
  const toggleAssistant = () => {
    setInspector(false)
    session.getState().setCameraPathPickerOpen(false)
    setChatOpen(!assistantOpen)
  }
  const boundWidth = (value: number) =>
    Math.min(Math.max(260, value), Math.min(620, window.innerWidth - 24))
  return (
    <div
      ref={setContainer}
      data-director-desk-root="true"
      className="relative flex size-full flex-col overflow-hidden bg-inset text-sm text-contrast"
      style={
        {
          '--drawer-width': width + 'px',
          '--monitor-right': panelOpen ? 'calc(var(--drawer-width) + 20px)' : '12px',
        } as CSSProperties
      }
    >
      <section
        data-director-stage
        className="group/stage relative isolate flex min-h-0 flex-1 flex-col [--camera-header:5.75rem] sm:flex-row md:[--camera-header:3rem]"
      >
        <header
          data-director-stage-header
          className={
            'pointer-events-none absolute inset-x-0 top-0 z-30 h-(--camera-header) [&>*]:pointer-events-auto ' +
            (cameraLayout ? 'bg-inset' : '')
          }
        >
          <DirectorViewSwitcher />
          <DirectorOutputToolbar {...output} />
        </header>
        <DirectorViewport
          resourcesOpen={editing && resources !== null}
          showTrajectories={paths}
          cameraLayout={cameraLayout}
        />
        {editing && (
          <>
            <DirectorResourceRail
              panel={resources}
              setPanel={setResources}
              onMotionPrompt={() => {
                const prompt = generation.node?.data.prompt ?? ''
                const oldSkill = directorSkillPrefix(prompt)
                generation.setDraft(
                  '角色动作：' + (oldSkill ? prompt.slice(oldSkill.length + 1) : prompt),
                )
                session.getState().setCameraPathPickerOpen(false)
                setInspector(false)
                setChatOpen(true)
              }}
            />
            <DirectorPreviewMonitor
              split={split}
              onSplit={() => setSplit((v) => !v)}
              panelOpen={panelOpen}
            />
            {panelOpen && (
              <div className="absolute inset-y-0 top-24 right-2 bottom-24 z-20 flex w-(--drawer-width) max-w-[calc(100%-1rem)] flex-col rounded-2xl border border-border bg-panel shadow-panel md:top-[52px] md:right-3 md:bottom-14">
                <button
                  type="button"
                  role="slider"
                  aria-orientation="horizontal"
                  aria-label="调整右侧面板宽度"
                  aria-valuenow={width}
                  aria-valuemin={260}
                  aria-valuemax={620}
                  className="absolute inset-y-0 -left-1.5 z-10 w-3 cursor-col-resize touch-none rounded-full focus-visible:bg-selection/30"
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                      e.preventDefault()
                      setWidth((v) => boundWidth(v + (e.key === 'ArrowLeft' ? 16 : -16)))
                    }
                  }}
                  onPointerDown={(e) => {
                    gesture.current = { width, x: e.clientX }
                    e.currentTarget.setPointerCapture(e.pointerId)
                  }}
                  onPointerMove={(e) => {
                    if (gesture.current)
                      setWidth(boundWidth(gesture.current.width + gesture.current.x - e.clientX))
                  }}
                  onLostPointerCapture={() => {
                    gesture.current = null
                  }}
                />
                {propertyOpen ? (
                  <DirectorInspector onSendCameraShotToCanvas={output.onSendCameraShotToCanvas} />
                ) : (
                  container && (
                    <DirectorScenePrompt
                      controller={generation}
                      container={container}
                      onCollapse={() => {
                        setChatOpen(false)
                        chatTrigger.current?.focus()
                      }}
                    />
                  )
                )}
              </div>
            )}
            <div className="absolute right-2 bottom-2 z-20 flex gap-2 md:right-3">
              <Button
                ref={chatTrigger}
                size="sm"
                variant="secondary"
                aria-expanded={assistantOpen}
                onClick={toggleAssistant}
                className="min-h-8 min-w-8 rounded-full bg-panel shadow-panel"
              >
                <MessageCircle className="size-3.5" />与 AI 对话
              </Button>
              <Button
                size="sm"
                variant="secondary"
                aria-expanded={propertyOpen}
                onClick={toggleInspector}
                className="min-h-8 min-w-8 rounded-full bg-panel shadow-panel"
              >
                <Boxes className="size-3.5" />
                属性
              </Button>
            </div>
          </>
        )}
        <div
          className={
            editing
              ? 'absolute bottom-12 left-1/2 z-20 -translate-x-1/2 md:bottom-4'
              : 'absolute right-3 bottom-3 z-20'
          }
        >
          <DirectorBottomToolbar
            editing={editing}
            paths={paths}
            onTogglePaths={() => setPaths(!paths)}
          />
        </div>
      </section>
      <DirectorTimelinePanel />
    </div>
  )
}
