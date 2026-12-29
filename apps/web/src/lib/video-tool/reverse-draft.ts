// Used for the current tab when the browser denies persistent session storage.
let transientDraft: { key: string; value: string } | undefined

function draftKey(userId: string, scopeId: string, requestId: string) {
  return 'opengencanvas:video-reverse:draft:' + JSON.stringify([userId, scopeId, requestId])
}

export function readReverseDraft(
  userId: string,
  scopeId: string,
  requestId: string,
  original: string,
) {
  if (typeof window === 'undefined') return original
  const key = draftKey(userId, scopeId, requestId)
  if (transientDraft?.key === key) return transientDraft.value
  try {
    return sessionStorage.getItem(key) ?? original
  } catch {
    return original
  }
}
export function writeReverseDraft(
  userId: string,
  scopeId: string,
  requestId: string,
  value: string,
  original: string,
) {
  const key = draftKey(userId, scopeId, requestId)
  try {
    if (value === original) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, value)
    if (transientDraft?.key === key) transientDraft = undefined
    return true
  } catch {
    transientDraft = { key, value }
    return false
  }
}
