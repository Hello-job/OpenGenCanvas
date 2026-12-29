import { agentMessages } from '@/i18n/messages/agent'
import { useEffect, useRef, useState } from 'react'
import { uploadAgentImage } from '@/services/api/image-assets'
import type { AgentPromptPart } from '@opengencanvas/client/types/agent'
import { useQueryClient } from '@tanstack/react-query'
import { uploadAgentFile } from '@/pages/agent/services/agent-files'

export function useAgentAttachmentUpload(
  userId: string,
  onUploaded: (part: AgentPromptPart) => void,
  onBusyChange: (busy: boolean) => void,
) {
  const client = useQueryClient()
  const operation = useRef<{ run: () => Promise<AgentPromptPart>; dispose: () => void } | null>(
    null,
  )
  const mounted = useRef(true)
  const lock = useRef(false)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      operation.current?.dispose()
    }
  }, [])
  const run = async () => {
    if (!operation.current || lock.current) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      const part = await operation.current.run()
      if (!mounted.current) return
      onUploaded(part)
      operation.current.dispose()
      operation.current = null
      setPending(false)
      onBusyChange(false)
    } catch (cause) {
      if (mounted.current)
        setError(cause instanceof Error ? cause.message : agentMessages.attachments.uploadFailed)
    } finally {
      lock.current = false
      if (mounted.current) setBusy(false)
    }
  }
  const choose = (file: File) => {
    if (operation.current || lock.current) return
    const image = ['image/png', 'image/jpeg', 'image/webp'].includes(file.type)
    const document = /\.(pdf|docx|txt|md)$/i.test(file.name)
    if (image && file.size > 30 * 1024 * 1024) {
      setError(agentMessages.attachments.imageTooLarge)
      return
    }
    if ((!image && !document) || file.size === 0) {
      setError(agentMessages.attachments.fileRequirements)
      return
    }
    if (!image) {
      const requestId = crypto.randomUUID()
      const controller = new AbortController()
      operation.current = {
        dispose: () => controller.abort(),
        run: async () => {
          const result = await uploadAgentFile(requestId, file, controller.signal)
          client.setQueryData(['agent-file', userId, result.id], result)
          return { type: 'file', fileId: result.id }
        },
      }
    } else {
      const requestId = crypto.randomUUID()
      const controller = new AbortController()
      operation.current = {
        dispose: () => controller.abort(),
        run: async () => ({
          type: 'image',
          assetId: (await uploadAgentImage(requestId, file, controller.signal)).id,
        }),
      }
    }
    setPending(true)
    onBusyChange(true)
    void run()
  }
  const cancel = () => {
    if (busy) return
    operation.current?.dispose()
    operation.current = null
    setPending(false)
    setError('')
    onBusyChange(false)
  }
  return { choose, retry: run, cancel, busy, pending, error }
}
