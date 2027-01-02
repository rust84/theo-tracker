import { makeEvent } from '@theo/shared'
import type { AppEvent, ToiletKind } from '@theo/shared'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useRef, useState, type ReactElement } from 'react'
import { addPendingEvent, allEvents } from '../db'
import { sleepState } from '../insights'
import { sync } from '../sync'
import { AteIcon, PeeIcon, PooIcon, SleepIcon, WalkIcon, WokeIcon } from './icons'
import { AteSheet } from './AteSheet'
import { PlacePicker } from './PlacePicker'

type LogButtonsProps = {
  onLogged?: () => void
}

type LogButton = 'pee' | 'poo' | 'ate' | 'sleep' | 'walk'

type ButtonStyle = {
  className: string
  icon?: ReactElement
}

const buttonStyles: Record<LogButton, ButtonStyle> = {
  pee: { className: 'bg-pee-soft', icon: <PeeIcon /> },
  poo: { className: 'bg-poo-soft', icon: <PooIcon /> },
  ate: { className: 'bg-ate-soft', icon: <AteIcon /> },
  sleep: { className: 'bg-woke-soft' },
  walk: { className: 'bg-woke-soft', icon: <WalkIcon /> },
}

const buttonClass = 'min-h-24 rounded-2xl flex flex-col items-center justify-center gap-1 font-bold text-xl text-ink'

export function LogButtons({ onLogged }: LogButtonsProps) {
  const [toiletKind, setToiletKind] = useState<ToiletKind | null>(null)
  const [ateOpen, setAteOpen] = useState(false)
  const [acknowledged, setAcknowledged] = useState<LogButton | null>(null)
  const [pending, setPending] = useState<LogButton | null>(null)
  const pendingRef = useRef<LogButton | null>(null)
  const events = useLiveQuery(() => allEvents(), [])
  const asleep = events !== undefined && sleepState(events) === 'asleep'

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
    <div className="grid grid-cols-6 gap-4 p-4">
      <button
        type="button"
        className={`${buttonClass} col-span-3 ${buttonStyles.pee.className} ${
          pending !== null || acknowledged === 'pee' ? 'disabled:opacity-60' : ''
        } ${acknowledged === 'pee' ? 'ring-2 ring-honey' : ''}`}
        disabled={pending !== null || acknowledged === 'pee'}
        onClick={() => setToiletKind('pee')}
      >
        {buttonStyles.pee.icon}
        {acknowledged === 'pee' ? 'Logged ✓' : 'Pee'}
      </button>
      <button
        type="button"
        className={`${buttonClass} col-span-3 ${buttonStyles.poo.className} ${
          pending !== null || acknowledged === 'poo' ? 'disabled:opacity-60' : ''
        } ${acknowledged === 'poo' ? 'ring-2 ring-honey' : ''}`}
        disabled={pending !== null || acknowledged === 'poo'}
        onClick={() => setToiletKind('poo')}
      >
        {buttonStyles.poo.icon}
        {acknowledged === 'poo' ? 'Logged ✓' : 'Poo'}
      </button>
      <button
        type="button"
        className={`${buttonClass} col-span-2 ${buttonStyles.ate.className} ${
          pending !== null || acknowledged === 'ate' ? 'disabled:opacity-60' : ''
        } ${acknowledged === 'ate' ? 'ring-2 ring-honey' : ''}`}
        disabled={pending !== null || acknowledged === 'ate'}
        onClick={() => setAteOpen(true)}
      >
        {buttonStyles.ate.icon}
        {acknowledged === 'ate' ? 'Logged ✓' : 'Ate'}
      </button>
      <button
        type="button"
        className={`${buttonClass} col-span-2 ${buttonStyles.sleep.className} ${
          pending !== null || acknowledged === 'sleep' ? 'disabled:opacity-60' : ''
        } ${acknowledged === 'sleep' ? 'ring-2 ring-honey' : ''}`}
        disabled={events === undefined || pending !== null || acknowledged === 'sleep'}
        onClick={() => void record(makeEvent(asleep ? 'wake' : 'sleep'), 'sleep')}
      >
        {asleep ? <WokeIcon /> : <SleepIcon />}
        {acknowledged === 'sleep' ? 'Logged ✓' : asleep ? 'Woke' : 'Sleep'}
      </button>
      <button
        type="button"
        className={`${buttonClass} col-span-2 ${buttonStyles.walk.className} ${
          pending !== null || acknowledged === 'walk' ? 'disabled:opacity-60' : ''
        } ${acknowledged === 'walk' ? 'ring-2 ring-honey' : ''}`}
        disabled={pending !== null || acknowledged === 'walk'}
        onClick={() => void record(makeEvent('walk'), 'walk')}
      >
        {buttonStyles.walk.icon}
        {acknowledged === 'walk' ? 'Logged ✓' : 'Walk'}
      </button>
    </div>
  )
}

export default LogButtons
