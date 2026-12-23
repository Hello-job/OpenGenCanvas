export type GoogleCredentialResponse = { credential: string }

export type GoogleIdentity = {
  initialize: (options: {
    client_id: string
    nonce: string
    auto_select: boolean
    callback: (response: GoogleCredentialResponse) => void
  }) => void
  renderButton: (
    element: HTMLElement,
    options: {
      theme: 'outline' | 'outline_dark'
      size: 'large'
      text: 'continue_with'
      width: number
      click_listener: () => void
    },
  ) => void
  prompt: () => void
  cancel: () => void
  disableAutoSelect: () => void
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdentity } }
  }
}
