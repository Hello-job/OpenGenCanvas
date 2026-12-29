import { FileText, Sparkles } from 'lucide-react'
import {
  agentImages,
  parseAgentParts,
  renderAgentPrompt,
  validAgentImageOrder,
} from '@/pages/agent/utils/composer'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'

export function RequestBodyContent({
  content,
  text,
  imageUrl,
}: {
  content: AgentRunDetail['messages'][number]['content']
  text: string
  imageUrl?: (assetId: string) => string | undefined
}) {
  const parts = parseAgentParts(content.parts)
  const order =
    content.imageOrder === undefined
      ? undefined
      : parts && validAgentImageOrder(parts, content.imageOrder)
        ? content.imageOrder
        : undefined
  const validOrder = content.imageOrder === undefined || order !== undefined
  const images = new Map(
    agentImages(parts ?? [], order).map((part, index) => [part.assetId, index + 1]),
  )
  const files = Array.isArray(content.files)
    ? content.files.filter(
        (file): file is { id: string; name: string } =>
          !!file && typeof file.id === 'string' && typeof file.name === 'string',
      )
    : []
  const skill =
    content.skill &&
    typeof content.skill === 'object' &&
    'name' in content.skill &&
    typeof content.skill.name === 'string'
      ? content.skill.name
      : undefined
  return (
    <div
      data-slot="message-content"
      className="text-sm leading-6 wrap-anywhere whitespace-pre-wrap"
    >
      {skill && (
        <span className="mr-1 inline-flex items-center gap-1 rounded-[var(--radius-control)] border border-line px-1.5 py-0.5 align-middle">
          <Sparkles className="size-3.5" />
          {skill}
        </span>
      )}
      {parts && validOrder && renderAgentPrompt(parts, order) === text ? (
        parts.map((part, index) =>
          part.type === 'text' ? (
            <span key={index}>{part.text}</span>
          ) : part.type === 'image' ? (
            <a
              key={index}
              href={imageUrl ? imageUrl(part.assetId) : `/api/v1/image-assets/${part.assetId}`}
              target="_blank"
              rel="noreferrer"
              className="mx-0.5 inline-flex items-center gap-1 rounded-[var(--radius-control)] border border-line bg-surface px-1 py-0.5 align-middle"
            >
              <img
                src={imageUrl ? imageUrl(part.assetId) : `/api/v1/image-assets/${part.assetId}`}
                alt=""
                className="size-5 rounded object-cover"
              />
              图片 {images.get(part.assetId)}
            </a>
          ) : (
            <a
              key={index}
              href={`/api/v1/agent/files/${part.fileId}`}
              download
              className="mx-0.5 inline-flex max-w-full items-center gap-1 rounded-[var(--radius-control)] border border-line bg-surface px-1.5 py-0.5 align-middle"
            >
              <FileText className="size-3.5 shrink-0" />
              <span className="truncate">
                {files.find((file) => file.id === part.fileId)?.name ?? '文件'}
              </span>
            </a>
          ),
        )
      ) : (
        <>
          {text}
          {imageUrl &&
            parts &&
            validOrder &&
            parts
              .filter((part) => part.type === 'image')
              .map((part) =>
                part.type === 'image' && imageUrl(part.assetId) ? (
                  <a
                    key={part.assetId}
                    href={imageUrl(part.assetId)}
                    target="_blank"
                    rel="noreferrer"
                    className="mx-1 inline-flex align-middle"
                  >
                    <img
                      src={imageUrl(part.assetId)}
                      alt={`图片 ${images.get(part.assetId)}`}
                      className="size-12 rounded-[var(--radius-control)] object-cover"
                    />
                  </a>
                ) : null,
              )}
        </>
      )}
    </div>
  )
}
