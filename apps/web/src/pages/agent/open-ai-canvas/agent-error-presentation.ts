// Ported from open-ai-canvas @ 39b8116d (MIT).
// Copyright (c) 2026 ddcat and Open AI Canvas contributors.
// Source and integration changes: docs/agent-source-port.md.
import { APIError as ApiError } from '@openmera/client/services/api/auth'
import { agentMessages } from '@/i18n/messages/agent'

export function agentErrorPresentation(
  cause: unknown,
  fallback: string = agentMessages.serviceError.failed,
) {
  const text =
    typeof cause === 'string' ? cause.trim() : cause instanceof Error ? cause.message : fallback
  if (cause instanceof ApiError && cause.status === 404) {
    return {
      title: agentMessages.serviceError.missingResourceTitle,
      text: text || agentMessages.serviceError.missingResource,
      meta: agentMessages.serviceError.missingResourceHelp,
    }
  }
  if (cause instanceof ApiError && cause.status === 501) {
    return {
      title: agentMessages.serviceError.capabilityUnavailableTitle,
      text: text || agentMessages.serviceError.capabilityUnavailable,
    }
  }
  // 渠道、鉴权、配额等业务错误保留真实语义，不能按 message 猜测为服务未部署。
  return { title: fallback, text: text || fallback }
}

export function agentErrorContent(text: string, title: string) {
  // 只拆分服务端公开提示中的诊断尾注，不据此推断错误类型或改变业务语义。
  const diagnostic = text
    .trim()
    .match(/^([\s\S]*?)；如反复出现，请把诊断号\s+([a-zA-Z0-9:_-]+)\s+反馈给管理员[。.]?$/)
  const description = (diagnostic?.[1] ?? text).trim()
  return {
    description: description === title.trim() ? '' : description,
    diagnosticId: diagnostic?.[2],
  }
}

export function agentSubmissionErrorTitle(cause: unknown, accepted: boolean, requestSent = true) {
  if (accepted) return agentMessages.submission.acceptedCleanupFailed
  if (!requestSent) return agentMessages.submission.unsent
  const status = cause instanceof ApiError ? cause.status : undefined
  if (status && [400, 401, 403, 404, 422].includes(status)) return agentMessages.submission.rejected
  if (status) return agentMessages.submission.failedAcknowledgment
  return agentMessages.submission.missingAcknowledgment
}
