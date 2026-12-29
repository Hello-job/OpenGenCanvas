import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useContext, useEffect, useRef, useState } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { useReactFlow } from '@xyflow/react'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import { createMediaUploadOperation } from '@/pages/canvas/editor/media/upload-operation'
import { uploadCanvasMedia } from '@/services/api/media-assets'

type Job = {
  id: string
  name: string
  status: 'queued' | 'uploading' | 'failed' | 'paused'
  paused?: boolean
  video: boolean
  progress?: number
  replace: (file: File) => void
  error?: string
  operation: ReturnType<typeof createMediaUploadOperation>
}
// File bytes and retry receipts live only in this page's upload queue, never in canvas nodes.
export function useCanvasMediaUpload() {
  const confirmAction = useAppConfirmation()

  const editor = useCanvasEditor()
  const persistence = useContext(PersistenceContext)
  const flow = useReactFlow()
  const inputRef = useRef<HTMLInputElement>(null)
  const destination = useRef({ x: 0, y: 0 })
  const queue = useRef<Job[]>([])
  const running = useRef(false)
  const mounted = useRef(true)
  const [jobs, setJobs] = useState<Job[]>([])
  const publish = () => {
    if (mounted.current) setJobs([...queue.current])
  }
  const process = async () => {
    if (running.current || queue.current.some((job) => job.status === 'failed')) return
    running.current = true
    try {
      while (mounted.current) {
        const job = queue.current.find((item) => item.status === 'queued')
        if (!job) break
        job.status = 'uploading'
        publish()
        try {
          const id = await job.operation.run()
          if (id && mounted.current)
            void flow.fitView({
              nodes: [{ id }],
              maxZoom: 1,
              padding: 0.4,
              duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180,
            })
          queue.current = queue.current.filter((item) => item !== job)
        } catch (error) {
          job.status = job.paused ? 'paused' : 'failed'
          job.error = job.paused
            ? '已暂停，分片保留 30 分钟'
            : error instanceof Error
              ? error.message
              : '上传失败'
        }
        publish()
        // Unknown results and lease conflicts must be resolved before later files advance.
        if (job.status === 'failed') break
      }
    } finally {
      running.current = false
    }
  }
  const receive = (
    files: File[],
    point: { x: number; y: number },
    target?: { id: string; expected?: string },
  ) => {
    if (!persistence || !editor.read().writable || !files.length) return
    const origin = flow.screenToFlowPosition(point)
    files.forEach((file, index) => {
      const make = (input: File) =>
        createMediaUploadOperation(
          editor,
          persistence.controller,
          input,
          { x: origin.x + index * 40, y: origin.y + index * 40 },
          uploadCanvasMedia,
          target,
          (value) => {
            job.progress = value
            publish()
          },
        )
      const job: Job = {
        id: crypto.randomUUID(),
        name: file.name,
        status: 'queued',
        video: file.type.startsWith('video/'),
        operation: make(file),
        replace(next) {
          if (job.status !== 'failed' || job.operation.inserted) return
          job.operation.dispose()
          job.progress = undefined
          job.name = next.name
          job.video = next.type.startsWith('video/')
          job.operation = make(next)
          job.error = undefined
          job.status = 'queued'
          publish()
          void process()
        },
      }
      queue.current.push(job)
    })
    publish()
    void process()
  }
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      queue.current.forEach((job) => job.operation.dispose())
    }
  }, [])
  useBlocker({
    shouldBlockFn: async () =>
      queue.current.length > 0 && !(await confirmAction('素材尚未全部保存，仍要离开？')),
    enableBeforeUnload: () => queue.current.length > 0,
  })
  return {
    jobs,
    inputRef,
    receive,
    pick: (point: { x: number; y: number }) => {
      destination.current = point
      inputRef.current?.click()
    },
    picked: (files: File[]) => receive(files, destination.current),
    pause: (id: string) => {
      const job = queue.current.find((item) => item.id === id)
      if (!job || job.operation.inserted || job.status !== 'uploading') return
      job.paused = true
      job.operation.pause()
    },
    retry: (id: string) => {
      const job = queue.current.find((item) => item.id === id)
      if (job?.status === 'failed' || job?.status === 'paused') {
        job.paused = false
        job.status = 'queued'
        job.error = undefined
        void process()
      }
    },
    dismiss: (id: string) => {
      const job = queue.current.find((item) => item.id === id)
      if (job?.status === 'uploading') return
      job?.operation.dispose()
      queue.current = queue.current.filter((item) => item.id !== id)
      publish()
      void process()
    },
  }
}
