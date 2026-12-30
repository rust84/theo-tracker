import { makeEvent } from '@theo/shared'
import type { AppEvent, ToiletKind } from '@theo/shared'
import { useEffect, useRef, useState } from 'react'
import { addPendingEvent } from '../db'
import { sync } from '../sync'
import { AteSheet } from './AteSheet'
import { PlacePicker } from './PlacePicker'

type LogButtonsProps = {
  onLogged?: () => void
}

type LogButton = 'pee' | 'poo' | 'ate' | 'woke'

const buttonClass = 'min-h-24 rounded-lg bg-gray-100 text-2xl font-bold text-gray-900'

export function LogButtons({ onLogged }: LogButtonsProps) {
  const [toiletKind, setToiletKind] = useState<ToiletKind | null>(null)
  const [ateOpen, setAteOpen] = useState(false)
  const [acknowledged, setAcknowledged] = useState<LogButton | null>(null)
  const [pending, setPending] = useState<LogButton | null>(null)
  const pendingRef = useRef<LogButton | null>(null)

  useEffect(() => {
    if (acknowledged === null) return

    const timeout = setTimeout(() => setAcknowledged(null), 1000)
    return () => clearTimeout(timeout)
  }, [acknowledged])

  const record = async (event: AppEvent, source: LogButton): Promise<void> => {
    if (pendingRef.current !== null) return

    pendingRef.current = source
    setPending(source)
    try {
      await addPendingEvent(event)
    } catch (error) {
      console.error('Failed to log entry', error)
      pendingRef.current = null
      setPending(null)
      return
    }

    pendingRef.current = null
    setPending(null)
    onLogged?.()
    setAcknowledged(source)
    void sync().catch(() => undefined)
  }

  if (toiletKind !== null) {
    return (
      <PlacePicker
        kind={toiletKind}
        onCancel={() => setToiletKind(null)}
        onPick={(place) => {
          setToiletKind(null)
          void record(makeEvent('toilet', { kind: toiletKind, place }), toiletKind)
        }}
      />
    )
  }

  if (ateOpen) {
    return (
      <AteSheet
        onCancel={() => setAteOpen(false)}
        onSave={(amount) => {
          setAteOpen(false)
          void record(makeEvent('feed', amount === undefined ? undefined : { amount }), 'ate')
        }}
      />
    )
  }

  return (
    <div className="grid grid-cols-2 gap-4 p-4">
      <button
        type="button"
        className={buttonClass}
        disabled={pending !== null || acknowledged === 'pee'}
        onClick={() => setToiletKind('pee')}
      >
        {acknowledged === 'pee' ? 'Logged ✓' : 'Pee'}
      </button>
      <button
        type="button"
        className={buttonClass}
        disabled={pending !== null || acknowledged === 'poo'}
        onClick={() => setToiletKind('poo')}
      >
        {acknowledged === 'poo' ? 'Logged ✓' : 'Poo'}
      </button>
      <button
        type="button"
        className={buttonClass}
        disabled={pending !== null || acknowledged === 'ate'}
        onClick={() => setAteOpen(true)}
      >
        {acknowledged === 'ate' ? 'Logged ✓' : 'Ate'}
      </button>
      <button
        type="button"
        className={buttonClass}
        disabled={pending !== null || acknowledged === 'woke'}
        onClick={() => void record(makeEvent('wake'), 'woke')}
      >
        {acknowledged === 'woke' ? 'Logged ✓' : 'Woke'}
      </button>
    </div>
  )
}

export default LogButtons
