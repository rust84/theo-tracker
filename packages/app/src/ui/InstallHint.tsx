import { useEffect, useState } from 'react'

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>
}

export function InstallHint() {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)

  useEffect(() => {
    const handleBeforeInstallPrompt = (event: Event): void => {
      const promptEvent = event as BeforeInstallPromptEvent
      if (typeof promptEvent.prompt !== 'function') return

      event.preventDefault()
      setInstallPrompt(promptEvent)
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
  }, [])

  if (installPrompt !== null) {
    return (
      <button
        type="button"
        className="m-4 rounded-lg bg-green-600 px-4 py-2 text-sm font-bold text-white"
        onClick={() => void installPrompt.prompt()}
      >
        Install Theo
      </button>
    )
  }

  const userAgent = window.navigator.userAgent
  const isIosSafari =
    /iPad|iPhone|iPod/.test(userAgent) &&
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
