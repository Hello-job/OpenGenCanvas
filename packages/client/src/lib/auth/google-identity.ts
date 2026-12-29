import type { GoogleIdentity } from '@opengencanvas/client/types/google-identity'

const signedOutKey = 'opengencanvas.google-signed-out'
let loading: Promise<GoogleIdentity> | undefined

export function googleAutoSignInAllowed() {
  try {
    return sessionStorage.getItem(signedOutKey) !== '1'
  } catch {
    return false
  }
}

export function allowGoogleAutoSignIn() {
  try {
    sessionStorage.removeItem(signedOutKey)
  } catch {
    /* Storage can be unavailable. */
  }
}

export function disableGoogleAutoSignIn() {
  try {
    sessionStorage.setItem(signedOutKey, '1')
  } catch {
    /* SDK state still applies. */
  }
  window.google?.accounts.id.disableAutoSelect()
}

export function loadGoogleIdentity(): Promise<GoogleIdentity> {
  if (window.google?.accounts.id) return Promise.resolve(window.google.accounts.id)
  if (loading) return loading
  loading = new Promise<GoogleIdentity>((resolve, reject) => {
    const script = document.createElement('script')
    const timer = window.setTimeout(() => fail(), 15000)
    function fail() {
      window.clearTimeout(timer)
      script.remove()
      loading = undefined
      reject(new Error('Google 登录服务暂时无法加载，请重试'))
    }
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.referrerPolicy = 'origin'
    script.onload = () => {
      window.clearTimeout(timer)
      const identity = window.google?.accounts.id
      if (identity) resolve(identity)
      else fail()
    }
    script.onerror = fail
    document.head.append(script)
  })
  return loading
}
