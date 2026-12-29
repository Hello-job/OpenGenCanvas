import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useEffect, useRef, useState } from 'react'
import { Mic, Square, Upload } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { recordVoiceSample, type VoiceRecording } from '@/lib/audio/recording'
import { cloneAudioVoice, uploadVoiceSample } from '@/services/api/audio-voices'
import type { ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import type { VoiceCloneInput, VoiceSample } from '@/types/audio-voices'

export function VoiceCloneForm({
  model,
  done,
  busyChanged,
}: {
  model: ModelTemplate
  done: () => void
  busyChanged: (busy: boolean) => void
}) {
  const [name, setName] = useState('')
  const [consent, setConsent] = useState(false)
  const [sample, setSample] = useState<{
    blob: Blob
    source: 'recorded' | 'uploaded'
    url: string
    requestId: string
  }>()
  const [recording, setRecording] = useState<'idle' | 'waiting' | 'recording' | 'decoding'>('idle')
  const [seconds, setSeconds] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const recorder = useRef<VoiceRecording | undefined>(undefined)
  const mounted = useRef(true)
  const uploaded = useRef<{ id: string; value: VoiceSample } | undefined>(undefined)
  const cloneRequest = useRef<{ key: string; input: VoiceCloneInput } | undefined>(undefined)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      recorder.current?.cancel()
    }
  }, [])
  useEffect(
    () => () => {
      if (sample) URL.revokeObjectURL(sample.url)
    },
    [sample],
  )
  const replace = (blob: Blob, source: 'recorded' | 'uploaded') => {
    uploaded.current = undefined
    cloneRequest.current = undefined
    setSample({ blob, source, url: URL.createObjectURL(blob), requestId: crypto.randomUUID() })
    setError('')
  }
  const record = () => {
    setError('')
    setSeconds(0)
    setRecording('waiting')
    recorder.current = recordVoiceSample({
      started: () => {
        if (mounted.current) setRecording('recording')
      },
      time: (value) => {
        if (mounted.current) setSeconds(value)
      },
      ready: (blob) => {
        if (mounted.current) {
          replace(blob, 'recorded')
          setRecording('idle')
        }
      },
      error: (value) => {
        if (mounted.current) {
          setError(value.message)
          setRecording('idle')
        }
      },
    })
  }
  const submit = async () => {
    if (!sample || !name.trim() || !consent || busy || recording !== 'idle') return
    setBusy(true)
    busyChanged(true)
    setError('')
    try {
      let saved = uploaded.current
      if (saved?.id !== sample.requestId) {
        saved = {
          id: sample.requestId,
          value: await uploadVoiceSample(
            { requestId: sample.requestId, source: sample.source },
            sample.blob,
          ),
        }
        uploaded.current = saved
      }
      const key = JSON.stringify([model.id, model.revision, saved.value.asset.id, name.trim()])
      if (cloneRequest.current?.key !== key)
        cloneRequest.current = {
          key,
          input: {
            requestId: crypto.randomUUID(),
            modelId: model.id,
            templateRevision: model.revision,
            sampleAssetId: saved.value.asset.id,
            name: name.trim(),
            consent: true,
          },
        }
      await cloneAudioVoice(cloneRequest.current.input)
      if (mounted.current) done()
    } catch (value) {
      if (mounted.current)
        setError(value instanceof Error ? value.message : '未收到响应，请重试核对原请求')
    } finally {
      if (mounted.current) {
        setBusy(false)
        busyChanged(false)
      }
    }
  }
  return (
    <div className="flex flex-col gap-3">
      <label className="flex flex-col gap-2">
        音色名称
        <Input
          value={name}
          maxLength={100}
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={busy || recording !== 'idle'}
          onClick={() => file.current?.click()}
        >
          <Upload className="size-3.5" />
          上传
        </Button>
        <input
          ref={file}
          type="file"
          className="hidden"
          aria-label="上传克隆样本"
          accept="audio/mpeg,audio/wav,.mp3,.wav"
          onChange={(e) => {
            const value = e.target.files?.[0]
            e.target.value = ''
            if (!value) return
            if (value.size > 20 * 1024 * 1024) {
              setError('样本不能超过 20 MB')
              return
            }
            replace(value, 'uploaded')
          }}
        />
        {recording === 'idle' ? (
          <Button size="sm" variant="secondary" disabled={busy} onClick={record}>
            <Mic className="size-3.5" />
            录音
          </Button>
        ) : recording === 'waiting' ? (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              recorder.current?.cancel()
              setRecording('idle')
            }}
          >
            取消录音授权
          </Button>
        ) : (
          <Button
            size="sm"
            variant="secondary"
            disabled={recording === 'decoding'}
            onClick={() => {
              setRecording('decoding')
              recorder.current?.stop()
            }}
          >
            <Square className="size-3.5" />
            {recording === 'decoding' ? '读取中…' : `停止 ${seconds}s`}
          </Button>
        )}
      </div>
      <p className="text-muted-foreground">10 秒至 5 分钟，MP3 / WAV，20 MB 以内</p>
      {sample && (
        // oxlint-disable-next-line jsx-a11y/media-has-caption -- User-supplied voice samples have no transcript; preserve native keyboard-accessible playback.
        <audio className="h-10 w-full" controls src={sample.url} aria-label="克隆原始样本" />
      )}
      <Checkbox
        checked={consent}
        onCheckedChange={setConsent}
        disabled={busy}
        label="我有权使用并克隆该声音"
      />
      {error && <FormError>{error}</FormError>}
      <Button
        size="sm"
        variant="secondary"
        disabled={busy || !sample || !name.trim() || !consent || recording !== 'idle'}
        onClick={() => void submit()}
      >
        {busy ? '提交中…' : '创建音色'}
      </Button>
    </div>
  )
}
