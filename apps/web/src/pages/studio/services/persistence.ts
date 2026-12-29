import { studioMessages } from '@/i18n/messages/studio'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { saveStudio, studioSaveReceipt } from '@/pages/studio/services/studios'
import { writeStudioDraft, removeStudioDraft, type StudioDraft } from '@/services/studio-drafts'
import type { StudioSession } from '@/pages/studio/store/studio-session'
import type { StudioProject, StudioSaveInput } from '@/types/studio'

type Transport = {
  save: (id: string, input: StudioSaveInput) => Promise<StudioProject>
  receipt: (id: string, request: string) => Promise<StudioProject>
  writeDraft: (draft: StudioDraft) => Promise<unknown>
  removeDraft: (key: string) => Promise<unknown>
}
export class StudioPersistence {
  readonly pageId = crypto.randomUUID()
  private pending?: StudioDraft['pending']
  private inFlight?: Promise<void>
  private draftWrites = Promise.resolve<unknown>(undefined)
  private draftError?: Error
  private disposed = false
  private unsubscribe?: () => void
  private timer?: ReturnType<typeof setTimeout>
  private key: string
  constructor(
    private session: StudioSession,
    private owner: string,
    private transport: Transport = {
      save: saveStudio,
      receipt: studioSaveReceipt,
      writeDraft: writeStudioDraft,
      removeDraft: removeStudioDraft,
    },
  ) {
    this.key = `${owner}:${session.store.getState().projectId}:${this.pageId}`
  }
  resume() {
    if (this.unsubscribe && !this.disposed) return
    this.disposed = false
    this.unsubscribe = this.session.store.subscribe((state, old) => {
      if (state.sequence === old.sequence || !state.hydrated) return
      this.draft()
      if (state.mode === 'error' || state.mode === 'conflict') return
      clearTimeout(this.timer)
      this.timer = setTimeout(() => {
        void this.flush().catch(() => {})
      }, 400)
    })
  }
  private draft() {
    const state = this.session.store.getState()
    const draft: StudioDraft = {
      key: this.key,
      owner: this.owner,
      projectId: state.projectId,
      pageId: this.pageId,
      name: state.name,
      document: structuredClone(state.document),
      revision: state.revision,
      sequence: state.sequence,
      pending: this.pending ? structuredClone(this.pending) : undefined,
      updatedAt: Date.now(),
    }
    this.draftWrites = this.draftWrites
      .catch(() => {})
      .then(() => this.transport.writeDraft(draft))
      .then(() => {
        this.draftError = undefined
      })
      .catch(() => {
        this.draftError = new Error('本地草稿保存失败，请保留页面并重试保存')
        if (!this.disposed)
          this.session.store.setState({
            mode: 'error',
            error: '本地草稿保存失败，请保留页面并重试保存',
          })
      })
  }
  private async acknowledge(project: StudioProject, sequence: number) {
    const state = this.session.store.getState()
    // A late server response acknowledges only its frozen batch, never edits.
    this.session.store.setState({
      revision: project.revision,
      acknowledged: sequence,
      mode: state.sequence === sequence ? 'saved' : 'dirty',
      error: '',
    })
    this.pending = undefined
    if (state.sequence === sequence) {
      this.draftWrites = this.draftWrites
        .catch(() => {})
        .then(() => this.transport.removeDraft(this.key))
      await this.draftWrites
      if (this.session.store.getState().sequence !== sequence) this.draft()
    } else this.draft()
  }
  async flush(): Promise<void> {
    if (this.inFlight) {
      await this.inFlight
      return this.flush()
    }
    const state = this.session.store.getState()
    if (!state.hydrated || state.mode === 'conflict') throw new Error(state.error || '项目不可保存')
    if (state.sequence === state.acknowledged && !this.pending) return
    const batch = this.pending ?? {
      input: {
        requestId: crypto.randomUUID(),
        baseRevision: state.revision,
        name: state.name,
        document: structuredClone(state.document),
      },
      sequence: state.sequence,
    }
    this.pending = batch
    this.session.store.setState({ mode: 'saving', error: '' })
    this.draft()
    const work = (async () => {
      try {
        await this.draftWrites
        if (this.draftError) throw this.draftError
        const project = await this.transport.save(state.projectId, batch.input)
        await this.acknowledge(project, batch.sequence)
      } catch (error) {
        if (error instanceof APIError && error.status === 409)
          this.session.store.setState({ mode: 'conflict', error: error.message })
        else {
          if (error instanceof APIError && error.status === 400) this.pending = undefined
          this.session.store.setState({
            mode: 'error',
            error: error instanceof Error ? error.message : studioMessages.saveFailed,
          })
        }
        this.draft()
        throw error
      }
    })()
    this.inFlight = work
    try {
      await work
    } finally {
      if (this.inFlight === work) this.inFlight = undefined
    }
    if (!this.disposed && this.session.store.getState().mode === 'dirty') return this.flush()
  }
  async recover(draft: StudioDraft) {
    const state = this.session.store.getState()
    let revision = state.revision
    if (draft.pending) {
      try {
        const receipt = await this.transport.receipt(state.projectId, draft.pending.input.requestId)
        revision = receipt.revision
        if (draft.sequence === draft.pending.sequence) {
          await this.transport.removeDraft(draft.key)
          return
        }
      } catch (error) {
        if (!(error instanceof APIError && error.status === 404)) throw error
        if (draft.pending.input.baseRevision !== state.revision)
          throw new Error('草稿与云端版本冲突，请先导出草稿或重新载入')
      }
    }
    if (state.revision !== revision || (!draft.pending && draft.revision !== state.revision))
      throw new Error('草稿与云端版本冲突，请先导出草稿或重新载入')
    this.pending =
      draft.pending && revision === draft.pending.input.baseRevision ? draft.pending : undefined
    this.session.store.setState({
      name: draft.name,
      document: draft.document,
      sequence: Math.max(1, draft.sequence),
      acknowledged: 0,
      mode: 'dirty',
    })
    await this.draftWrites
    await this.transport.removeDraft(draft.key)
    return this.flush()
  }
  dispose() {
    this.disposed = true
    clearTimeout(this.timer)
    this.unsubscribe?.()
    this.unsubscribe = undefined
  }
}
