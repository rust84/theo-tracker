import { useEffect, useState } from 'react'

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
}

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null

function captureBeforeInstallPrompt(event: Event): void {
  const promptEvent = event as BeforeInstallPromptEvent
  if (typeof promptEvent.prompt !== 'function') return

  event.preventDefault()
  deferredInstallPrompt = promptEvent
}

function clearDeferredInstallPrompt(): void {
  deferredInstallPrompt = null
}

// Capture the browser event as soon as this module is imported, before React mounts.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', captureBeforeInstallPrompt)
  window.addEventListener('appinstalled', clearDeferredInstallPrompt)
}

// Test-only seam for clearing the module-level captured prompt between tests.
export function _resetForTests(): void {
  deferredInstallPrompt = null
}

export function InstallHint() {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(
    deferredInstallPrompt,
  )

  useEffect(() => {
    const handleBeforeInstallPrompt = (event: Event): void => {
      const promptEvent = event as BeforeInstallPromptEvent
      if (typeof promptEvent.prompt !== 'function') return

      setInstallPrompt(promptEvent)
    }
    const handleAppInstalled = (): void => setInstallPrompt(null)

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [])

  const install = (): void => {
    if (installPrompt === null) return
    const promptEvent = installPrompt

    try {
      void Promise.resolve(promptEvent.prompt()).catch(() => undefined)
    } catch {
      // A consumed prompt can also throw synchronously; it is spent either way.
    } finally {
      setInstallPrompt(null)
      if (deferredInstallPrompt === promptEvent) deferredInstallPrompt = null
    }
  }

  if (installPrompt !== null) {
    return (
      <button
        type="button"
        className="m-4 rounded-lg bg-green-600 px-4 py-2 text-sm font-bold text-white"
        onClick={install}
      >
        Install Theo
      </button>
    )
  }

  const userAgent = window.navigator.userAgent
  const isIos =
    /iPad|iPhone|iPod/.test(userAgent) ||
    (/Macintosh/.test(userAgent) && window.navigator.maxTouchPoints > 1)
  const isIosSafari =
    isIos &&
    /Safari/.test(userAgent) &&
    !/CriOS|EdgiOS|OPiOS|FxiOS/.test(userAgent)

  if (isIosSafari) {
    return (
      <p className="px-4 pb-4 text-sm text-gray-600">
        Add Theo to your Home Screen: Share → Add to Home Screen
      </p>
    )
  }

  return null
}

export default InstallHint
