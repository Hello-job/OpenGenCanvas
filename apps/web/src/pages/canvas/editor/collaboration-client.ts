import { Centrifuge } from 'centrifuge'
import { APIError } from '@opengencanvas/client/services/api/auth'
import * as api from '@/pages/canvas/services/canvases'
import type { CanvasAccess, CanvasCollaborationSync } from '@/types/canvas'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import { memberIds } from '@/pages/canvas/editor/groups/membership'
import { receiveCursor, pruneCursors } from '@/pages/canvas/store/canvas-cursor-store'

export class CanvasCollaborationClient {
  private socket?: Centrifuge
  private poll?: ReturnType<typeof setInterval>
  private unsubscribe?: () => void
  private stopped = false
  private cursorUnsubscribe?: () => void
  private cursorTimer?: ReturnType<typeof setTimeout>
  private cursorSending = false
  private cursorSequence = 0
  private cursorSentAt = 0
  private running?: Promise<void>
  private locking: Promise<void> = Promise.resolve()
  constructor(
    private editor: CanvasEditor,
    private id: string,
    private access: () => CanvasAccess,
    private revision: () => number,
    private receive: (value: CanvasCollaborationSync) => void,
    private fail: (error: unknown) => void,
    private dirtyNodes: () => string[],
  ) {}
  start() {
    this.editor.setCollaborationGate((ids, restore) => this.acquire(ids, restore))
    this.editor.session.setState({
      collaboration: true,
      collaborationSession: this.access().sessionId,
    })
    const url = new URL('/api/v1/realtime/connection/websocket', window.location.href)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    this.socket = new Centrifuge(url.toString(), {
      data: {
        canvasId: this.id,
        sessionId: this.access().sessionId,
        generation: this.access().generation,
      },
      maxReconnectDelay: 5000,
    })
    this.socket.on('publication', ({ data }) => {
      if (receiveCursor(this.editor.cursors, data, this.access().sessionId)) return
      if (data?.type === 'changed') void this.sync().catch(this.fail)
    })
    this.socket.on('connected', () => {
      this.editor.session.setState({ realtimeConnected: true })
      void this.sync().catch(this.fail)
      this.scheduleCursor()
    })
    this.socket.on('connecting', () => {
      this.editor.session.setState({ realtimeConnected: false })
      this.editor.cursors.setState({ remote: {} })
    })
    this.socket.on('disconnected', () => {
      this.editor.session.setState({ collaborationReady: false, realtimeConnected: false })
      this.editor.cursors.setState({ remote: {} })
    })
    this.cursorUnsubscribe = this.editor.cursors.subscribe((state, old) => {
      if (state.position !== old.position) this.scheduleCursor()
    })
    this.socket.connect()
    this.poll = setInterval(() => {
      pruneCursors(this.editor.cursors)
      if (this.editor.cursors.getState().position && Date.now() - this.cursorSentAt > 4000)
        this.scheduleCursor()
      void this.sync()
        .then(() => this.selection())
        .catch(this.fail)
    }, 1500)
    this.unsubscribe = this.editor.session.subscribe((state, old) => {
      if (state.selectedIds !== old.selectedIds) void this.selection().catch(this.fail)
    })
    void this.sync()
      .then(() => this.selection())
      .catch(this.fail)
  }
  sync(): Promise<void> {
    if (this.stopped) return Promise.resolve()
    if (this.running) return this.running
    this.running = api
      .syncCanvas(this.id, this.access(), this.revision())
      .then((value) => {
        if (this.stopped) return
        this.editor.session.setState({
          locks: value.locks,
          peers: value.peers,
          collaborationReady: true,
        })
        this.receive(value)
        pruneCursors(this.editor.cursors, new Set(value.peers.map((p) => p.sessionId)))
      })
      .catch((e) => {
        this.editor.session.setState({ collaborationReady: false })
        throw e
      })
      .finally(() => {
        this.running = undefined
      })
    return this.running
  }
  acquire(ids: string[], restore = false) {
    const result = this.locking
      .catch(() => {})
      .then(async () => {
        if (this.stopped) return
        await api.lockCanvasNodes(this.id, this.access(), [...new Set(ids)], false, restore)
        await this.sync()
        this.editor.commands.initializeModels()
        this.editor.commands.setWritable(this.editor.session.getState().writable)
      })
    this.locking = result
    return result
  }
  async selection() {
    if (this.stopped || !this.editor.session.getState().canEdit) return
    const state = this.editor.read(),
      wanted = new Set([...state.selectedIds, ...this.dirtyNodes()])
    for (const id of state.selectedIds) {
      const node = state.nodes.find((n) => n.id === id)
      if (node) for (const member of memberIds(node)) wanted.add(member)
    }
    const existing = new Set(state.knownNodeIds)
    const owned = state.locks
      .filter((l) => l.sessionId === this.access().sessionId)
      .map((l) => l.nodeId)
    const missing = [...wanted].filter((id) => existing.has(id) && !owned.includes(id))
    if (missing.length)
      try {
        await this.acquire(missing)
      } catch (e) {
        if (!(e instanceof APIError) || e.code !== 'canvas_node_locked') throw e
      }
    const release = owned.filter((id) => !wanted.has(id))
    if (release.length) {
      await api.lockCanvasNodes(this.id, this.access(), release, true)
      await this.sync()
    }
  }
  reconnect() {
    this.socket?.disconnect()
    this.socket?.setData({
      canvasId: this.id,
      sessionId: this.access().sessionId,
      generation: this.access().generation,
    })
    this.socket?.connect()
  }
  private scheduleCursor() {
    if (
      this.stopped ||
      this.cursorSending ||
      this.cursorTimer ||
      this.socket?.state !== 'connected'
    )
      return
    const delay = this.editor.cursors.getState().position
      ? Math.max(0, 100 - (Date.now() - this.cursorSentAt))
      : 0
    this.cursorTimer = setTimeout(() => {
      this.cursorTimer = undefined
      const socket = this.socket
      if (this.stopped || socket?.state !== 'connected') return
      const position = this.editor.cursors.getState().position
      this.cursorSending = true
      this.cursorSentAt = Date.now()
      void socket
        .publish(`canvas:${this.id}`, { type: 'cursor', position, sequence: ++this.cursorSequence })
        .catch(() => {
          // Cursor state is disposable; never retry or fail a graph save for it.
        })
        .finally(() => {
          this.cursorSending = false
          if (this.editor.cursors.getState().position !== position) this.scheduleCursor()
        })
    }, delay)
  }
  stop() {
    this.stopped = true
    this.editor.setCollaborationGate(undefined)
    clearInterval(this.poll)
    clearTimeout(this.cursorTimer)
    this.cursorUnsubscribe?.()
    this.editor.cursors.setState({ remote: {}, position: null })
    this.unsubscribe?.()
    this.socket?.disconnect()
  }
}
