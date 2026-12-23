import { useEffect, useState } from 'react'
import { Copy, Check } from 'lucide-react'
import { conversationMessages as copy } from '@/i18n/messages/conversation-text'

type CodeProps = { text: string; language: string; streaming: boolean }
const aliases = new Map(
  Object.entries({
    mjs: 'js',
    cjs: 'js',
    mts: 'ts',
    cts: 'ts',
    'c++': 'cpp',
    'c#': 'csharp',
    zsh: 'shellscript',
    shell: 'shellscript',
    mdx: 'markdown',
  }),
)

async function highlight(source: string, language: string) {
  const { bundledLanguages, codeToTokens } = await import('shiki')
  const key = language.toLowerCase()
  const lang = aliases.get(key) ?? key
  if (!Object.hasOwn(bundledLanguages, lang)) return
  const { tokens } = await codeToTokens(source, {
    lang: lang as keyof typeof bundledLanguages,
    themes: { light: 'github-light', dark: 'github-dark' },
  })
  return tokens.map((row) =>
    row.map((token) => ({
      text: token.content,
      color:
        token.htmlStyle?.['--shiki-dark'] && token.color
          ? `light-dark(${token.color}, ${token.htmlStyle['--shiki-dark']})`
          : token.color,
    })),
  )
}

export function MessageCode({ text, language, streaming }: CodeProps) {
  const [copied, setCopied] = useState(false)
  const [paint, setPaint] = useState<{
    source: string
    language: string
    rows: Awaited<ReturnType<typeof highlight>>
  }>()
  useEffect(() => {
    if (!copied) return
    const timeout = window.setTimeout(() => setCopied(false), 1600)
    return () => window.clearTimeout(timeout)
  }, [copied])
  useEffect(() => {
    if (streaming || !language || !text || /^(?:text|txt|plain)$/iu.test(language)) return
    let active = true
    void highlight(text, language)
      .then((rows) => {
        if (active && rows) setPaint({ source: text, language, rows })
      })
      .catch(() => {
        /* Syntax highlighting is optional. Keep the escaped source visible. */
      })
    return () => {
      active = false
    }
  }, [text, language, streaming])
  const rows =
    !streaming && paint?.source === text && paint.language === language ? paint.rows : undefined
  const Icon = copied ? Check : Copy
  async function copyText() {
    try {
      await navigator.clipboard.writeText(text.replace(/\n$/u, ''))
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }
  return (
    <div className="my-3 overflow-hidden rounded-lg border border-line bg-contrast/[0.04]">
      <div className="flex items-center justify-between border-b border-line px-3 py-1 text-sm text-soft">
        {language || copy.code}
        <button
          type="button"
          className="grid size-8 place-items-center rounded-lg hover:bg-surface-hover"
          onClick={copyText}
          aria-label={copied ? copy.copied : copy.copy}
        >
          <Icon className="size-3.5" aria-hidden />
        </button>
      </div>
      <pre className="overflow-x-auto p-3 text-sm leading-relaxed whitespace-pre">
        <code>
          {rows
            ? rows.map((row, i) => (
                <span key={i}>
                  {i ? '\n' : ''}
                  {row.map(({ text: part, color }, j) => (
                    <span key={j} style={{ color }}>
                      {part}
                    </span>
                  ))}
                </span>
              ))
            : text}
        </code>
      </pre>
    </div>
  )
}
