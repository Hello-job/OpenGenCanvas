import { useEffect, useState } from 'react'
import { createStudioSession } from '@/pages/studio/store/studio-session'
import { StudioPersistence } from '@/pages/studio/services/persistence'
import { getStudio } from '@/pages/studio/services/studios'
import { readStudioDrafts, type StudioDraft } from '@/services/studio-drafts'

export function useStudioProject(projectId: string, userId: string) {
  const [session] = useState(() => createStudioSession(projectId))
  const [persistence] = useState(() => new StudioPersistence(session, userId))
  const [drafts, setDrafts] = useState<StudioDraft[]>([])
  useEffect(() => {
    persistence.resume()
    const controller = new AbortController()
    void Promise.all([getStudio(projectId, controller.signal), readStudioDrafts(userId, projectId)])
      .then(([detail, rows]) => {
        if (controller.signal.aborted) return
        session.hydrate(detail.project, detail.assets)
        setDrafts(rows)
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          session.store.setState({
            mode: 'error',
            error: error instanceof Error ? error.message : '项目读取失败',
          })
      })
    const beforeUnload = (event: BeforeUnloadEvent) => {
      const state = session.store.getState()
      if (state.sequence !== state.acknowledged) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      controller.abort()
      persistence.dispose()
      window.removeEventListener('beforeunload', beforeUnload)
    }
  }, [projectId, userId, session, persistence])
  return { session, persistence, drafts, setDrafts }
}
