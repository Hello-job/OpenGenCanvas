import { studioMessages } from '@/i18n/messages/studio'
import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react'
import { useStore } from 'zustand'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { APIError } from '@opengencanvas/client/services/api/auth'
import {
  getAgentRequest,
  getStudioModelCatalog,
  stopAgentRun,
  submitAgentRun,
  subscribeAgentSession,
} from '@/pages/agent'
import { getStudioConversation } from '@/pages/studio/services/studios'
import {
  readStudioRequest,
  removeStudioRequest,
  writeStudioRequest,
  type StudioRequestDraft,
} from '@/services/studio-requests'
import type { AgentInput, AgentRunDetail } from '@opengencanvas/client/types/agent'
import type { StudioSession } from '@/pages/studio/store/studio-session'
import type { StudioPersistence } from '@/pages/studio/services/persistence'
import { applyStudioResult, sameStudioBase } from '@/pages/studio/scene/merge'
import { studioPrepared, studioMissingBuild } from '@/pages/studio/scene/prepared'

import type { StudioRuntime } from '@/pages/studio/rendering/runtime'
import { useStudioSceneBridge } from '@/pages/studio/hooks/use-studio-scene-bridge'

const active = (status: string) =>
  ['queued', 'running', 'waiting_input', 'waiting_approval', 'waiting_external'].includes(status)

export function useStudioAgent(
  session: StudioSession,
  persistence: StudioPersistence,
  userId: string,
  runtime: MutableRefObject<StudioRuntime | null>,
) {
  const queryClient = useQueryClient(),
    projectId = session.store.getState().projectId
  const queryKey = ['studio-conversation', userId, projectId]
  const [sending, setSending] = useState(false),
    [error, setError] = useState(''),
    [unknown, setUnknown] = useState<StudioRequestDraft | null>(null)
  const [ready, setReady] = useState(false),
    posting = useRef(false),
    applied = useRef(new Set<string>())
  const hydrated = useStore(session.store, (s) => s.hydrated)
  const editing = useStore(session.store, (s) => s.editing)
  const requestKey = `${userId}:${projectId}`
  const catalog = useQuery({
    queryKey: ['studio-models', userId],
    queryFn: getStudioModelCatalog,
    retry: false,
  })
  const conversation = useQuery({
    queryKey,
    queryFn: () => getStudioConversation(projectId),
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.turns.some((turn) => active(turn.run.status)) ? 1000 : false,
  })
  const turns = conversation.data?.turns ?? [],
    running = [...turns].reverse().find((turn) => active(turn.run.status))
  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: ['studio-conversation', userId, projectId] }),
    [queryClient, userId, projectId],
  )
  useStudioSceneBridge(session, persistence, runtime, running, refresh, setError)
  useEffect(() => {
    let live = true
    void readStudioRequest(requestKey)
      .then(async (pending) => {
        if (!live) return
        if (!pending) {
          setReady(true)
          return
        }
        try {
          await getAgentRequest(pending.input.requestId)
          await removeStudioRequest(requestKey, pending.input.requestId)
          if (live) {
            await refresh()
            setReady(true)
          }
        } catch (e) {
          if (live) {
            setReady(true)
            setUnknown(pending)
            setError(
              e instanceof APIError && e.status === 404
                ? '提交结果待核对，可继续核对或重发原请求'
                : '请求状态读取失败',
            )
          }
        }
      })
      .catch(() => {
        if (live) setError('请求草稿读取失败，发送已暂停')
      })
    return () => {
      live = false
    }
  }, [requestKey, refresh])
  useEffect(() => {
    const id = conversation.data?.sessionId
    if (!id) return
    return subscribeAgentSession(id, {
      onEvent: () => {
        void refresh()
      },
      onReset: () => {
        void refresh()
      },
      onState: () => {},
    })
  }, [conversation.data?.sessionId, refresh])
  const apply = useCallback(
    async (turn: AgentRunDetail, replace = false) => {
      const result = studioPrepared(turn)
      if (!result) return
      const state = session.store.getState()
      const repair = replace && studioMissingBuild(state.document, result, turn.run.id)
      if (state.document.appliedRunIds?.includes(turn.run.id) && !repair) return
      if (result.build && state.document.baseAssetId === result.build.asset.id) return
      if (state.editing) throw new Error('请先完成当前拖动')
      if (
        !replace &&
        !result.baseDocument &&
        (state.revision !== result.baseRevision || state.sequence !== state.acknowledged)
      )
        throw new Error('场景已有修改，生成结果已保留，请先预览')
      if (state.mode === 'conflict') throw new Error('请先处理保存冲突')
      const merged = applyStudioResult(
        repair
          ? {
              ...state.document,
              appliedRunIds: state.document.appliedRunIds?.filter((id) => id !== turn.run.id),
            }
          : state.document,
        result.baseDocument ?? state.document,
        result,
        turn.run.id,
        repair ? false : replace,
      )
      if (result.build) session.addAsset(result.build.asset)
      session.edit(() => merged)
      await persistence.flush()
    },
    [session, persistence],
  )
  useEffect(() => {
    const turn = conversation.data?.turns.at(-1),
      state = session.store.getState()
    if (
      !turn ||
      !state.hydrated ||
      state.editing ||
      state.exporting ||
      state.mode === 'conflict' ||
      applied.current.has(turn.run.id) ||
      state.document.appliedRunIds?.includes(turn.run.id) ||
      !studioPrepared(turn)
    )
      return
    const prepared = studioPrepared(turn)
    if (prepared?.baseDocument && (prepared.build || prepared.readStepId)) {
      if (!sameStudioBase(state.document, prepared.baseDocument)) return
    } else if (prepared?.baseRevision !== state.revision || state.sequence !== state.acknowledged)
      return
    applied.current.add(turn.run.id)
    void apply(turn).catch((e: unknown) =>
      setError(e instanceof Error ? e.message : '结果应用失败'),
    )
  }, [conversation.data, session, apply, hydrated, editing])
  const post = async (input: AgentInput) => {
    if (posting.current) return false
    posting.current = true
    setSending(true)
    setError('')
    try {
      const draft = { key: requestKey, input, createdAt: Date.now() }
      await writeStudioRequest(draft)
      try {
        await submitAgentRun(input)
      } catch (e) {
        if (e instanceof APIError && e.status >= 400 && e.status < 500) {
          await removeStudioRequest(requestKey, input.requestId)
          throw e
        }
        setUnknown(draft)
        throw new Error('提交结果未知，请核对原请求')
      }
      await removeStudioRequest(requestKey, input.requestId)
      setUnknown(null)
      await refresh()
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : '发送失败')
      return false
    } finally {
      posting.current = false
      setSending(false)
    }
  }
  return {
    catalog,
    conversation,
    turns,
    running,
    sending,
    error,
    unknown,
    ready,
    apply,
    refresh,
    send: async (text: string, modelId: string, imageAssetIds: string[]) => {
      if (!ready || unknown || running || sending || !text.trim()) return false
      const model = catalog.data?.models.find((m) => m.id === modelId)
      if (!model) {
        setError('请选择可用模型')
        return false
      }
      if (session.store.getState().editing) {
        setError('请先完成当前拖动')
        return false
      }
      try {
        await persistence.flush()
      } catch (e) {
        setError(e instanceof Error ? e.message : studioMessages.saveFailed)
        return false
      }
      return post({
        requestId: crypto.randomUUID(),
        sessionId: '',
        expectedRevision: 0,
        modelId,
        modelRevision: model.revision,
        text: '',
        studio: {
          projectId,
          projectRevision: session.store.getState().revision,
          prompt: text.trim(),
          imageAssetIds,
          liveScene: true,
        },
      })
    },
    stop: async () => {
      if (running) {
        await stopAgentRun(running.run.id)
        await refresh()
      }
    },
    check: async () => {
      if (!unknown) return
      try {
        await getAgentRequest(unknown.input.requestId)
        await removeStudioRequest(requestKey, unknown.input.requestId)
        setUnknown(null)
        setError('')
        await refresh()
      } catch (e) {
        setError(
          e instanceof APIError && e.status === 404
            ? '服务端尚无该请求，可重发原请求'
            : '请求状态读取失败',
        )
      }
    },
    retryOriginal: () => (unknown ? post(unknown.input) : Promise.resolve(false)),
  }
}
export type StudioAgentController = ReturnType<typeof useStudioAgent>
