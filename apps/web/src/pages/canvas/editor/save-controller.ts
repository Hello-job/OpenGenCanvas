import { APIError } from '@opengencanvas/client/services/api/auth'
import * as api from '@/pages/canvas/services/canvases'
import {
  readCanvasDraft,
  removeCanvasDraft,
  writeCanvasDraft,
  type CanvasJournal,
} from '@/services/canvas-drafts'
import type {
  CanvasAccess,
  CanvasSnapshot,
  CanvasBatch,
  CanvasCollaborationSync,
} from '@/types/canvas'
import type { ImageTaskInput } from '@opengencanvas/client/types/image-generation'
import type { createCanvasEditor } from '@/pages/canvas/editor/editor'
import {
  acknowledgeCanvas,
  canvasDiff,
  canvasSnapshot,
  copyCanvasSnapshot,
  positionOnlyBatch,
} from './persistence'
import { CanvasCollaborationClient } from './collaboration-client'
import { mergeCollaboration } from './collaboration'

export type SaveStatus = {
  mode: 'loading' | 'saved' | 'saving' | 'draft' | 'error' | 'readonly' | 'conflict'
  message: string
  localSaved: boolean
  hasRecovery: boolean
}
const initial: SaveStatus = { mode: 'loading', message: '', localSaved: false, hasRecovery: false }
export class CanvasSaveController {
  private status = { ...initial }
  private base?: CanvasSnapshot
  private revision = 0
  private access?: CanvasAccess
  private pending?: CanvasJournal['pending']
  private source?: CanvasJournal
  private conflict?: CanvasSnapshot
  private key = ''
  private pointer: string
  private sourceKey?: string
  private stopped = true
  private epoch = 0
  private ready = false
  private timer?: ReturnType<typeof setTimeout>
  private heartbeat?: ReturnType<typeof setInterval>
  private running?: Promise<void>
  private localWrite: Promise<void> = Promise.resolve()
  private localSequence = 0
  private firstDirty = 0
  private unsubscribe?: () => void
  private renewing = false
  private collaboration?: CanvasCollaborationClient
  private channel?: BroadcastChannel
  private team = false
  private proof(): CanvasAccess {
    const access = this.access ?? { sessionId: '', generation: 0 }
    if (!this.team) return access
    return {
      ...access,
      collaboration: {
        protocol: 1,
        nodes: Object.fromEntries(this.base?.nodes.map((n) => [n.id, n.version ?? 0]) ?? []),
        edges: Object.fromEntries(this.base?.edges.map((e) => [e.id, e.version ?? 0]) ?? []),
        locks: Object.fromEntries(
          this.store.session
            .getState()
            .locks.filter((l) => l.sessionId === access.sessionId)
            .map((l) => [l.nodeId, l.generation]),
        ),
      },
    }
  }
  private diff() {
    if (!this.base) return null
    const local = this.snapshot()
    return canvasDiff(
      this.base,
      this.team ? { ...local, viewport: this.base.viewport } : local,
      this.proof(),
      this.revision,
    )
  }
  private operationProof() {
    const c = this.proof().collaboration
    if (!c || !this.base) return c
    const ids = new Set(Object.keys(c.locks)),
      edges: Record<string, number> = {}
    for (const edge of this.base.edges)
      if (ids.has(edge.target)) {
        ids.add(edge.source)
        edges[edge.id] = edge.version ?? 0
      }
    return {
      ...c,
      nodes: Object.fromEntries(
        [...ids]
          .map((id) => [id, c.nodes[id]])
          .filter((v): v is [string, number] => v[1] !== undefined),
      ),
      edges,
    }
  }
  private receiveTeam(value: CanvasCollaborationSync, ack = false, ownNodes = new Set<string>()) {
    if (!this.base || this.stopped || (this.pending && !ack)) return
    this.store.session.setState({
      locks: value.locks,
      peers: value.peers,
      collaborationReady: true,
    })
    if (this.status.mode === 'conflict') return
    this.store.session.setState({ canEdit: value.canEdit })
    this.store.session.setState({ knownNodeIds: this.base.nodes.map((n) => n.id) })
    if (!value.canEdit) this.store.commands.setWritable(false)
    if (value.revision === this.revision) return
    const remote = value.snapshot
      ? canvasSnapshot(value.snapshot)
      : value.events.reduce(acknowledgeCanvas, this.base)
    const merged = mergeCollaboration(this.base, this.snapshot(), remote)
    const before = this.base
    this.base = remote
    this.revision = value.revision
    this.store.session.setState({ knownNodeIds: remote.nodes.map((n) => n.id) })
    this.store.commands.receiveRemote(merged, before, remote, ownNodes)
  }
  constructor(
    private store: ReturnType<typeof createCanvasEditor>,
    private userId: string,
    readonly canvasId: string,
    private update: (status: SaveStatus) => void,
  ) {
    this.pointer = `opengencanvas:canvas:${userId}:${canvasId}`
  }
  private emit(value: Partial<SaveStatus>) {
    this.status = { ...this.status, ...value }
    if (!this.stopped) this.update(this.status)
  }
  private snapshot() {
    return this.store.snapshot()
  }
  private journal(): CanvasJournal | undefined {
    return this.base
      ? {
          version: 1,
          key: this.key,
          userId: this.userId,
          canvasId: this.canvasId,
          revision: this.revision,
          base: this.base,
          local: this.snapshot(),
          pending: this.pending,
        }
      : undefined
  }
  get dirty() {
    return !!this.pending || !!this.diff()
  }
  get needsUnloadWarning() {
    return this.dirty && !this.status.localSaved
  }
  private writeJournal() {
    const value = this.journal()
    if (!value || !this.key) return Promise.resolve()
    const sequence = ++this.localSequence
    value.sequence = sequence
    this.emit({ localSaved: false })
    this.localWrite = this.localWrite
      .catch(() => {})
      .then(async () => {
        // Coalesce mouse moves and keystrokes that arrived while a previous transaction was committing.
        if (sequence !== this.localSequence) return
        try {
          await writeCanvasDraft(value)
          if (sequence === this.localSequence) this.emit({ localSaved: true })
        } catch {
          this.emit({ localSaved: false, message: '本地草稿不可用，请保持页面打开直到同步完成' })
        }
      })
    return this.localWrite
  }
  async start() {
    const epoch = ++this.epoch
    this.stopped = false
    this.ready = false
    this.store.commands.setWritable(false)
    this.emit({ ...initial })
    if (this.sourceKey === undefined) {
      try {
        this.sourceKey = sessionStorage.getItem(this.pointer) ?? ''
      } catch {
        this.sourceKey = ''
      }
    }
    const sessionId = crypto.randomUUID()
    this.key = `${this.userId}:${this.canvasId}:${sessionId}`
    try {
      await this.localWrite
      if (epoch !== this.epoch || this.stopped) return
      if (this.sourceKey) {
        try {
          const draft = await readCanvasDraft(this.sourceKey)
          if (draft?.userId === this.userId && draft.canvasId === this.canvasId) this.source = draft
        } catch {
          this.emit({ message: '本地草稿读取失败' })
        }
      }
      const lease = await api.claimCanvas(this.canvasId, sessionId)
      this.team = lease.collaboration === true
      this.store.session.setState({ collaboration: this.team, collaborationSession: sessionId })
      if (lease.canEdit !== undefined) this.store.session.setState({ canEdit: lease.canEdit })
      if (epoch !== this.epoch || this.stopped) {
        if (lease.editable)
          void api
            .releaseCanvas(this.canvasId, { sessionId, generation: lease.generation })
            .catch(() => {})
        return
      }
      this.access = { sessionId, generation: lease.generation }
      if (lease.editable) await this.loadEditable()
      else {
        const doc = await api.loadCanvas(this.canvasId)
        this.store.session.setState({ scopeId: doc.canvas.scopeId, canEdit: doc.canvas.canEdit })
        if (this.stopped) return
        this.base = canvasSnapshot(doc)
        this.revision = doc.canvas.revision
        this.store.commands.load(this.base)
        this.ready = true
        this.emit({
          mode: 'readonly',
          message: doc.canvas.canEdit === false ? '当前空间为只读' : '编辑连接已断开，请重新连接',
        })
      }
      if (this.stopped) return
      this.unsubscribe = this.store.document.subscribe((state, old) => {
        if (
          state.nodes !== old.nodes ||
          state.edges !== old.edges ||
          state.name !== old.name ||
          state.viewport !== old.viewport
        )
          this.changed()
      })
      this.heartbeat = setInterval(() => void this.renew(), 10000)
      if (!this.team && typeof window !== 'undefined' && window.BroadcastChannel) {
        try {
          this.channel = new window.BroadcastChannel(this.pointer)
          this.channel.onmessage = ({ data }) => {
            if (typeof data === 'number' && data > this.revision) void this.renew()
          }
        } catch {
          // Restricted browser contexts still refresh on focus and heartbeat.
        }
      }
      if (this.team) {
        this.collaboration = new CanvasCollaborationClient(
          this.store,
          this.canvasId,
          () => this.proof(),
          () => this.revision,
          (v) => {
            try {
              this.receiveTeam(v)
            } catch (e) {
              void this.rejectExternalWrite(
                new APIError(409, e instanceof Error ? e.message : '画布已有更新'),
              )
            }
          },
          (e) => {
            if (e instanceof APIError && [401, 403, 404, 409, 423].includes(e.status))
              void this.rejectExternalWrite(e)
          },
          () => (this.dirty ? Object.keys(this.proof().collaboration?.locks ?? {}) : []),
        )
        this.collaboration.start()
      }
    } catch (e) {
      if (!this.stopped)
        this.emit({ mode: 'error', message: e instanceof Error ? e.message : '画布加载失败' })
    }
  }
  private async loadEditable() {
    const doc = await api.loadCanvas(this.canvasId)
    this.store.session.setState({ scopeId: doc.canvas.scopeId, canEdit: doc.canvas.canEdit })
    if (this.stopped) return
    if (doc.canvas.canEdit === false) {
      this.base = canvasSnapshot(doc)
      this.revision = doc.canvas.revision
      this.store.commands.load(this.base)
      this.ready = true
      this.store.commands.setWritable(false)
      this.emit({ mode: 'readonly', message: '当前空间为只读' })
      return
    }
    const server = canvasSnapshot(doc)
    let candidate = this.source
    if (candidate?.pending) {
      try {
        const result = await api.savedBatch(this.canvasId, candidate.pending.batch.requestId)
        candidate = {
          ...candidate,
          base: acknowledgeCanvas(candidate.base, result),
          revision: result.canvas.revision,
          pending: undefined,
        }
      } catch (e) {
        if (!(e instanceof APIError) || e.status !== 404) throw e
      }
    }
    this.base = server
    this.revision = doc.canvas.revision
    this.pending = undefined
    this.firstDirty = 0
    if (
      this.team &&
      candidate?.pending &&
      candidate.key === this.key &&
      candidate.pending.batch.sessionId === this.access?.sessionId &&
      candidate.pending.batch.generation === this.access?.generation &&
      !candidate.pending.rejected
    ) {
      this.base = candidate.base
      this.revision = candidate.revision
      this.pending = candidate.pending
      this.store.commands.setWritable(true)
      this.ready = true
      this.source = undefined
      this.conflict = undefined
      this.emit({ mode: 'draft', message: '', hasRecovery: false })
      this.changed()
      return
    }
    if (
      candidate &&
      ((this.team && !candidate.pending) ||
        (!this.team && !candidate.pending?.origin && candidate.revision < doc.canvas.revision))
    ) {
      try {
        candidate = {
          ...candidate,
          local: mergeCollaboration(candidate.base, candidate.local, server),
          pending: undefined,
          base: server,
          revision: doc.canvas.revision,
        }
      } catch (e) {
        this.conflict = candidate.local
        this.store.commands.load(server, doc.nodes)
        this.store.commands.setWritable(false)
        this.ready = true
        this.emit({
          mode: 'conflict',
          message: e instanceof Error ? e.message : '服务器已有更新',
          hasRecovery: true,
        })
        return
      }
    }
    if (
      (this.team && candidate?.pending) ||
      (candidate?.pending?.origin === 'agent' && candidate.pending.rejected)
    ) {
      this.conflict = candidate.local
      this.store.commands.load(server, doc.nodes)
      this.store.commands.setWritable(false)
      this.ready = true
      this.emit({
        mode: 'conflict',
        message: 'Agent 修改保存失败，草稿已保留，请核对后恢复',
        hasRecovery: true,
      })
      return
    }
    if (
      candidate &&
      candidate.revision !== doc.canvas.revision &&
      canvasDiff(
        candidate.base,
        candidate.local,
        { sessionId: '', generation: 0 },
        candidate.revision,
      )
    ) {
      this.conflict = candidate.local
      this.store.commands.load(server)
      this.store.commands.setWritable(false)
      this.ready = true
      this.emit({
        mode: 'conflict',
        message: '服务器已有新版本，本地草稿已保留',
        hasRecovery: true,
      })
      return
    }
    const local = candidate && candidate.revision === doc.canvas.revision ? candidate.local : server
    this.store.commands.load(local, doc.nodes)
    this.store.commands.setWritable(true)
    this.ready = true
    this.conflict = undefined
    this.source = undefined
    try {
      sessionStorage.setItem(this.pointer, this.key)
      this.sourceKey = this.key
    } catch {
      this.emit({ message: '本地草稿不可用' })
    }
    this.emit({ mode: 'saved', message: '', hasRecovery: false })
    if (this.dirty) this.changed()
  }
  private changed() {
    if (!this.ready || !this.store.read().writable || this.stopped || !this.base) return
    if (!this.dirty && !this.pending) {
      this.emit({ mode: 'saved', hasRecovery: false })
      return
    }
    void this.writeJournal()
    this.emit({ mode: this.running ? 'saving' : 'draft' })
    if (!this.firstDirty) this.firstDirty = Date.now()
    clearTimeout(this.timer)
    this.timer = setTimeout(
      () => void this.flush().catch(() => {}),
      Math.max(1, Math.min(500, 2000 - (Date.now() - this.firstDirty))),
    )
  }
  async flush() {
    if (this.running) return this.running
    if (!this.ready || !this.store.read().writable || !this.access || !this.base)
      throw new Error(this.status.message || '画布尚不可编辑')
    clearTimeout(this.timer)
    this.running = this.saveLoop()
    try {
      await this.running
    } finally {
      this.running = undefined
    }
  }
  // A clean tab refreshes on notification or focus. A dirty tab rebases only
  // after the server has definitely rejected its batch, never on a lost ACK.
  private async refreshPersonal(rejected?: CanvasJournal['pending']) {
    const epoch = this.epoch
    const doc = await api.loadCanvas(this.canvasId)
    if (
      this.stopped ||
      epoch !== this.epoch ||
      !this.base ||
      !this.store.read().writable ||
      this.pending !== rejected ||
      doc.canvas.revision <= this.revision ||
      (!rejected && this.dirty)
    )
      return false
    if (doc.canvas.canEdit === false) throw new APIError(403, 'forbidden')
    const before = this.base
    const remote = canvasSnapshot(doc)
    let merged: CanvasSnapshot
    try {
      merged = mergeCollaboration(before, this.snapshot(), remote)
    } catch {
      // Keep the original rejected batch and draft for conflict recovery.
      return false
    }
    // Each open page keeps its camera. Receiving a remote pan must not
    // enqueue a write that restores this page's old viewport.
    this.base = { ...remote, viewport: before.viewport }
    this.revision = doc.canvas.revision
    this.pending = undefined
    this.store.commands.receiveRemote(merged, before, remote, new Set())
    return true
  }
  private async saveLoop() {
    const epoch = this.epoch
    let executing: CanvasJournal['pending']
    let rebases = 0
    try {
      while (!this.stopped && this.store.read().writable && this.base && this.access) {
        if (!this.pending) {
          if (this.collaboration) await this.collaboration.sync()
          let batch = this.diff()
          if (batch && this.collaboration) {
            const ids = new Set([...batch.nodes.update.map((n) => n.id), ...batch.nodes.delete])
            const members = (data: CanvasSnapshot['nodes'][number]['data'] | undefined) =>
              data?.group?.members ??
              data?.storyboard?.slots.filter((id): id is string => !!id) ??
              []
            const nodes = new Map(this.base.nodes.map((n) => [n.id, n]))
            for (const n of batch.nodes.create) for (const id of members(n.data)) ids.add(id)
            for (const n of batch.nodes.update)
              if (
                n.changes.data &&
                JSON.stringify(members(nodes.get(n.id)?.data)) !==
                  JSON.stringify(members(n.changes.data))
              )
                for (const id of [...members(nodes.get(n.id)?.data), ...members(n.changes.data)])
                  ids.add(id)
            for (const id of batch.nodes.delete)
              for (const child of members(nodes.get(id)?.data)) ids.add(child)
            const links = new Map(this.base.edges.map((e) => [e.id, e]))
            for (const e of [
              ...batch.edges.create,
              ...batch.edges.update.map((v) => v.changes),
              ...batch.edges.delete.flatMap((id) => (links.has(id) ? [links.get(id)!] : [])),
            ]) {
              ids.add(e.source)
              ids.add(e.target)
            }
            for (const e of this.base.edges)
              if (batch.nodes.delete.includes(e.source) || batch.nodes.delete.includes(e.target)) {
                ids.add(e.source)
                ids.add(e.target)
              }
            const existing = new Set(this.base.nodes.map((n) => n.id))
            const needed = [...ids].filter(
              (id) => existing.has(id) && !this.proof().collaboration?.locks[id],
            )
            if (needed.length) await this.collaboration.acquire(needed)
            batch = this.diff()
          }
          const snapshot = this.snapshot()
          if (!batch) {
            const sequence = this.localSequence
            await this.localWrite
            await removeCanvasDraft(this.key, sequence).catch(() => {})
            if (this.dirty || this.pending) continue
            this.emit({ mode: 'saved', message: '', hasRecovery: false })
            return
          }
          this.pending = { batch, snapshot }
        }
        executing = this.pending
        await this.writeJournal()
        let writing = this.localWrite
        while (true) {
          await writing
          if (writing === this.localWrite) break
          writing = this.localWrite
        }
        if (epoch !== this.epoch || this.pending !== executing) return
        this.emit({ mode: 'saving', message: '' })
        let response
        try {
          response = await api.saveCanvas(this.canvasId, executing.batch)
        } catch (error) {
          if (
            !this.team &&
            !executing.origin &&
            !executing.batch.scriptApply &&
            error instanceof APIError &&
            error.status === 409 &&
            error.code === 'canvas_revision_changed' &&
            rebases < 3 &&
            (await this.refreshPersonal(executing))
          ) {
            rebases++
            executing = undefined
            continue
          }
          throw error
        }
        rebases = 0
        // A lease re-acquisition may have loaded a newer document while this response was in transit.
        if (epoch !== this.epoch || this.pending !== executing) return
        if (this.collaboration) {
          const previous = this.base
          this.base = {
            ...acknowledgeCanvas(this.base, response),
            name: executing.batch.name ?? previous.name,
            viewport: previous.viewport,
          }
          const localIds = new Set(this.snapshot().nodes.map((n) => n.id))
          const restored = response.nodes.deleted.filter((id) => localIds.has(id))
          if (restored.length) await this.collaboration.acquire(restored, true)
          const sync = await api.syncCanvas(this.canvasId, this.access, this.revision)
          this.receiveTeam(
            sync,
            true,
            new Set([
              ...executing.batch.nodes.create.map((n) => n.id),
              ...executing.batch.nodes.update.map((n) => n.id),
              ...executing.batch.nodes.delete,
            ]),
          )
        } else {
          this.base = {
            ...acknowledgeCanvas(this.base, response),
            viewport: executing.batch.viewport ?? this.base.viewport,
          }
          this.revision = response.canvas.revision
          this.channel?.postMessage(this.revision)
        }
        this.pending = undefined
        this.firstDirty = 0
        this.store.receiveScriptAssets([...response.nodes.created, ...response.nodes.updated])
        if (this.dirty) await this.writeJournal()
      }
    } catch (e) {
      if (epoch !== this.epoch || (executing && this.pending !== executing)) return
      await this.writeJournal()
      const message = e instanceof Error ? e.message : '保存失败'
      if (e instanceof APIError && [401, 403, 404, 409, 423].includes(e.status)) {
        this.source = this.journal()
        this.conflict = this.snapshot()
        this.store.commands.setWritable(false)
        if ([403, 404].includes(e.status)) this.store.session.setState({ canEdit: false })
        this.emit({ mode: e.status === 409 ? 'conflict' : 'readonly', message, hasRecovery: true })
      } else {
        // A rejected document did not commit. Let the user fix it instead of pinning the bad batch forever.
        if (e instanceof APIError && e.status === 400) {
          // An Agent proposal must keep its original receipt identity. Leaving its
          // local nodes dirty here would let autosave submit them under a new ID.
          if (this.pending?.origin === 'agent') {
            this.pending.rejected = true
            this.source = this.journal()
            this.conflict = this.snapshot()
            await this.writeJournal()
            this.store.commands.setWritable(false)
            this.emit({ mode: 'conflict', message, hasRecovery: true })
            throw e
          }
          this.pending = undefined
          await this.writeJournal()
        }
        this.emit({ mode: 'error', message })
        if (!this.stopped && (!(e instanceof APIError) || e.status >= 500))
          this.timer = setTimeout(() => void this.flush().catch(() => {}), 3000)
      }
      throw e
    }
  }
  async renew() {
    if (
      this.renewing ||
      !this.access ||
      this.stopped ||
      (this.team && this.status.mode === 'conflict')
    )
      return
    this.renewing = true
    const previous = this.access
    try {
      const lease = await api.claimCanvas(this.canvasId, previous.sessionId, previous.generation)
      if (this.stopped) return
      if (lease.collaboration && !this.team) {
        await this.writeJournal()
        this.sourceKey = this.key
        this.access = { sessionId: previous.sessionId, generation: lease.generation }
        this.stop()
        await this.start()
        return
      }
      if (this.team && lease.collaboration) {
        this.access = { sessionId: previous.sessionId, generation: lease.generation }
        if (this.collaboration && lease.generation !== previous.generation)
          this.collaboration.reconnect()
      }
      if (lease.canEdit !== undefined) this.store.session.setState({ canEdit: lease.canEdit })
      if (!lease.editable) {
        if (this.store.read().writable && this.dirty) {
          this.source = this.journal()
          await this.writeJournal()
        }
        this.store.commands.setWritable(false)
        this.emit({
          mode: 'readonly',
          message:
            this.store.session.getState().canEdit === false
              ? '当前空间为只读'
              : '编辑连接已断开，请重新连接',
          hasRecovery: !!this.conflict || (!!this.source && this.source.key === this.key),
        })
        return
      }
      this.access = { sessionId: previous.sessionId, generation: lease.generation }
      if (this.collaboration && lease.generation !== previous.generation)
        this.collaboration.reconnect()
      if (
        (!this.store.read().writable && this.status.mode !== 'conflict') ||
        lease.generation !== previous.generation
      ) {
        if (this.dirty && this.ready) this.source = this.journal()
        await this.loadEditable()
      } else if (
        !this.team &&
        (lease.revision ?? 0) > this.revision &&
        this.store.read().writable &&
        !this.dirty
      ) {
        await this.refreshPersonal()
      }
    } catch (e) {
      if (this.dirty) {
        this.source = this.journal()
        await this.writeJournal()
      }
      this.store.commands.setWritable(false)
      this.emit({
        mode: 'readonly',
        message: e instanceof Error ? e.message : '编辑资格暂时无法确认',
        hasRecovery: !!this.source && this.source.key === this.key,
      })
    } finally {
      this.renewing = false
    }
  }
  private agentWrite: Promise<void> = Promise.resolve()
  applyAgentBatch(batch: CanvasBatch) {
    const result = this.agentWrite
      .catch(() => {})
      .then(async () => {
        // A refresh/unknown ACK checks the authoritative receipt before touching local state.
        try {
          await api.savedBatch(this.canvasId, batch.requestId)
          return
        } catch (e) {
          if (!(e instanceof APIError) || e.status !== 404) throw e
        }
        await this.beforeOperation()
        // The server checks every intervening receipt under the canvas lock.
        // Only position edits can pass across viewport-only saves.
        if (this.revision !== batch.baseRevision && !positionOnlyBatch(batch))
          throw new APIError(409, 'canvas_revision_changed')
        const before = this.snapshot()
        const nodes = new Map(before.nodes.map((n) => [n.id, n]))
        const edges = new Map(before.edges.map((e) => [e.id, e]))
        if (batch.nodes.delete.length || batch.edges.update.length)
          throw new Error('不支持的画布操作')
        for (const n of batch.nodes.create) {
          if (nodes.has(n.id)) throw new Error('节点已存在')
          // Never restore an asset-only node as an empty node and autosave away its reference.
          if (n.data.assetId && n.result?.id !== n.data.assetId)
            throw new Error('引用素材信息未加载，请重新读取')
          nodes.set(n.id, n)
        }
        for (const { id, changes } of batch.nodes.update) {
          const node = nodes.get(id)
          if (!node) throw new Error('节点已删除')
          const fields = Object.fromEntries(Object.entries(changes).filter(([, v]) => v != null))
          nodes.set(id, { ...node, ...fields })
        }
        for (const id of batch.edges.delete) edges.delete(id)
        for (const e of batch.edges.create) {
          if (edges.has(e.id) || !nodes.has(e.source) || !nodes.has(e.target))
            throw new Error('连线节点已变更')
          edges.set(e.id, e)
        }
        const after = { ...before, nodes: [...nodes.values()], edges: [...edges.values()] }
        // Set the immutable batch before the synchronous store notification can schedule a save.
        this.pending = {
          origin: 'agent',
          batch: {
            ...batch,
            ...this.access!,
            nodes: {
              ...batch.nodes,
              create: batch.nodes.create.map((node) => ({ ...node, result: undefined })),
            },
          },
          snapshot: after,
        }
        this.store.commands.applyAgentDocument(after)
        await this.writeJournal()
        await this.flush()
      })
    this.agentWrite = result
    return result
  }
  async beforeGenerate(nodeId?: string) {
    if (this.collaboration) await this.flush()
    if (this.collaboration && nodeId) await this.collaboration.acquire([nodeId])
    return this.beforeOperation()
  }
  async beforeOperation(): Promise<
    Required<
      Pick<ImageTaskInput, 'canvasId' | 'canvasRevision' | 'sessionId' | 'leaseGeneration'>
    > &
      Pick<ImageTaskInput, 'scopeId' | 'collaboration'>
  > {
    await this.renew()
    await this.flush()
    if (!this.access || !this.store.read().writable) throw new Error('画布尚不可编辑')
    return {
      scopeId: this.store.session.getState().scopeId,
      canvasId: this.canvasId,
      canvasRevision: this.revision,
      sessionId: this.access.sessionId,
      leaseGeneration: this.access.generation,
      ...(this.team ? { collaboration: this.operationProof() } : {}),
    }
  }
  async rejectExternalWrite(error: unknown) {
    if (!(error instanceof APIError) || ![401, 403, 404, 409, 423].includes(error.status)) return
    this.source = this.journal()
    this.conflict = this.snapshot()
    await this.writeJournal()
    this.store.commands.setWritable(false)
    if ([403, 404].includes(error.status)) this.store.session.setState({ canEdit: false })
    this.emit({
      mode: error.status === 409 ? 'conflict' : 'readonly',
      message: error.message,
      hasRecovery: this.dirty,
    })
  }
  async useServer() {
    if (!this.access || this.stopped) return
    const lease = await api.claimCanvas(
      this.canvasId,
      this.access.sessionId,
      this.access.generation,
    )
    if (!lease.editable) throw new Error('编辑连接已断开，请重新连接')
    this.access = { ...this.access, generation: lease.generation }
    const doc = await api.loadCanvas(this.canvasId)
    this.store.session.setState({ scopeId: doc.canvas.scopeId, canEdit: doc.canvas.canEdit })
    if (this.stopped) return
    this.base = canvasSnapshot(doc)
    this.revision = doc.canvas.revision
    this.pending = undefined
    this.source = undefined
    this.conflict = undefined
    this.store.commands.load(this.base)
    this.store.commands.setWritable(true)
    this.emit({ mode: 'saved', message: '', hasRecovery: false })
    await removeCanvasDraft(this.key).catch(() => {})
  }
  async copy(recovery = false) {
    const original = recovery
      ? (this.conflict ?? this.source?.local ?? this.snapshot())
      : this.store.read().writable
        ? this.snapshot()
        : canvasSnapshot(await api.loadCanvas(this.canvasId))
    const snapshot = copyCanvasSnapshot(original),
      created = await api.createCanvas(
        crypto.randomUUID(),
        snapshot.name,
        this.store.session.getState().scopeId,
      )
    const sessionId = crypto.randomUUID(),
      lease = await api.claimCanvas(created.id, sessionId)
    if (!lease.editable) throw new Error('副本暂不可编辑')
    const access: CanvasAccess = {
        sessionId,
        generation: lease.generation,
        ...(lease.collaboration
          ? { collaboration: { protocol: 1, nodes: {}, edges: {}, locks: {} } }
          : {}),
      },
      base = { name: created.name, nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } }
    const key = `${this.userId}:${created.id}:${sessionId}`
    try {
      const batch = canvasDiff(base, snapshot, access, 0)
      if (batch) {
        if (lease.collaboration) delete batch.viewport
        await writeCanvasDraft({
          version: 1,
          key,
          userId: this.userId,
          canvasId: created.id,
          revision: 0,
          base,
          local: snapshot,
          pending: { batch, snapshot },
        })
        sessionStorage.setItem(`opengencanvas:canvas:${this.userId}:${created.id}`, key)
        await api.saveCanvas(created.id, batch)
        await removeCanvasDraft(key).catch(() => {})
      }
    } finally {
      await api.releaseCanvas(created.id, access).catch(() => {})
    }
    return created.id
  }
  hide() {
    if (this.ready && this.store.read().writable) {
      void this.writeJournal()
      void this.flush().catch(() => {})
    }
    if (this.access) void api.releaseCanvas(this.canvasId, this.access).catch(() => {})
  }
  stop() {
    this.channel?.close()
    this.channel = undefined
    this.collaboration?.stop()
    this.stopped = true
    this.epoch++
    this.unsubscribe?.()
    clearTimeout(this.timer)
    clearInterval(this.heartbeat)
    if (this.ready && this.store.read().writable && this.dirty) void this.writeJournal()
    this.store.commands.setWritable(false)
    if (this.access) void api.releaseCanvas(this.canvasId, this.access).catch(() => {})
  }
}
