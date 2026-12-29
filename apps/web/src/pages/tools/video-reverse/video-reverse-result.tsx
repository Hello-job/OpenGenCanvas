import { useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { Check, Clapperboard, Copy } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { readReverseDraft, writeReverseDraft } from '@/lib/video-tool/reverse-draft'

export function VideoReverseResult({
  userId,
  scopeId,
  job,
  prompt,
  writable,
}: {
  userId: string
  scopeId: string
  job: string
  prompt: string
  writable: boolean
}) {
  const [text, setText] = useState(() => readReverseDraft(userId, scopeId, job, prompt))
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const navigate = useNavigate()
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setError('')
    } catch {
      field.current?.focus()
      field.current?.select()
      setError('提示词已选中，请使用系统复制操作')
    }
  }
  function change(value: string) {
    setText(value)
    setCopied(false)
    const stored = writeReverseDraft(userId, scopeId, job, value, prompt)
    setError(stored ? '' : '浏览器无法保存草稿，刷新会丢失编辑')
  }
  async function generate() {
    try {
      writeReverseDraft(userId, scopeId, job, text, prompt)
      await navigate({ to: '/tools/video-generator', search: { scopeId, reverse: job } })
    } catch {
      setError('无法带入提示词，请复制后在视频生成器中粘贴')
    }
  }
  return (
    <>
      <label className="flex flex-col gap-2 font-medium">
        反推提示词
        <textarea
          ref={field}
          rows={9}
          value={text}
          onChange={(e) => change(e.target.value)}
          className="min-h-24 w-full resize-y rounded-xl border border-border bg-field p-3 leading-relaxed font-normal outline-none focus:border-foreground/40"
        />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" disabled={!text.trim()} onClick={() => void copy()}>
          {copied ? <Check /> : <Copy />}
          {copied ? '已复制' : '复制提示词'}
        </Button>
        <Button disabled={!text.trim() || !writable} onClick={() => void generate()}>
          <Clapperboard />
          用于视频生成
        </Button>
      </div>
      {error && <FormError>{error}</FormError>}
    </>
  )
}
