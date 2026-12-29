import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { getImageDraft, saveImageDraft } from '../services/image-creations'
import type { ImageToolInput } from '@opengencanvas/client/types/image-tool'
import type { ImageCreationDraft } from '@opengencanvas/client/types/image-creations'

// One serial writer per mounted editor. A saved response never replaces newer local edits.
export function useImageCreationDraft(
  scopeId: string,
  context: string,
  input: ImageToolInput,
  writable: boolean,
  restore: (draft: ImageCreationDraft) => void,
) {
  const [ready, setReady] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [savedSnapshot, setSavedSnapshot] = useState('')
  const [reload, setReload] = useState(0)
  const [tick, setTick] = useState(0)
  const revision = useRef(0)
  const saved = useRef('')
  const writer = useRef(false)
  const restoreRef = useRef(restore)
  useLayoutEffect(() => {
    restoreRef.current = restore
  }, [restore])
  const snapshot = JSON.stringify(input)
  const latest = useRef(snapshot)
  useLayoutEffect(() => {
    latest.current = snapshot
  }, [snapshot])
  const failed = useRef(false)
  const key = `${scopeId}:${context}:${reload}`
  const activeKey = useRef(key)
  useLayoutEffect(() => {
    activeKey.current = key
    return () => {
      activeKey.current = ''
    }
  }, [key])
  useEffect(() => {
    const controller = new AbortController()
    setReady(false)
    failed.current = false
    setError('')
    void getImageDraft(scopeId, context, controller.signal)
      .then((draft) => {
        if (controller.signal.aborted) return
        revision.current = draft.revision
        restoreRef.current(draft)
        saved.current = draft.data ? JSON.stringify(draft.data) : latest.current
        setSavedSnapshot(saved.current)
        setStatus(draft.data ? '已保存' : '草稿')
        setReady(true)
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : '草稿读取失败')
      })
    return () => controller.abort()
  }, [scopeId, context, key])
  useEffect(() => {
    if (!ready || !writable || failed.current || snapshot === saved.current) return
    setStatus('未保存')
    const savingKey = key
    const timer = setTimeout(async () => {
      if (writer.current || activeKey.current !== savingKey) return
      writer.current = true
      setStatus('保存中')
      const body = latest.current
      try {
        const result = await saveImageDraft(
          scopeId,
          context,
          revision.current,
          JSON.parse(body) as ImageToolInput,
        )
        if (activeKey.current !== savingKey) return
        revision.current = result.revision
        saved.current = body
        setSavedSnapshot(body)
        setStatus(latest.current === body ? '已保存' : '未保存')
      } catch (cause) {
        if (activeKey.current === savingKey) {
          failed.current = true
          setError(cause instanceof Error ? cause.message : '草稿保存失败')
          setStatus('未保存')
        }
      } finally {
        writer.current = false
        if (activeKey.current === savingKey) setTick((value) => value + 1)
      }
    }, 600)
    return () => clearTimeout(timer)
  }, [ready, writable, snapshot, scopeId, context, tick, key])
  useEffect(() => {
    const protect = (event: BeforeUnloadEvent) => {
      if (latest.current !== saved.current) event.preventDefault()
    }
    window.addEventListener('beforeunload', protect)
    return () => window.removeEventListener('beforeunload', protect)
  }, [])
  return {
    ready,
    status,
    error,
    dirty: ready && snapshot !== savedSnapshot,
    reload: () => setReload((value) => value + 1),
  }
}
