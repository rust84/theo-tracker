import { makeEvent } from '@theo/shared'
import type { AppEvent, ToiletKind } from '@theo/shared'
import { useState } from 'react'
import { addPendingEvent } from '../db'
import { sync } from '../sync'
import { AteSheet } from './AteSheet'
import { PlacePicker } from './PlacePicker'

type LogButtonsProps = {
  onLogged?: () => void
}

export function LogButtons({ onLogged }: LogButtonsProps) {
  const [toiletKind, setToiletKind] = useState<ToiletKind | null>(null)
  const [ateOpen, setAteOpen] = useState(false)

  const record = async (event: AppEvent): Promise<void> => {
    await addPendingEvent(event)
    onLogged?.()
    void sync().catch(() => undefined)
  }

  if (toiletKind !== null) {
    return (
      <PlacePicker
        kind={toiletKind}
        onPick={(place) => {
          setToiletKind(null)
          void record(makeEvent('toilet', { kind: toiletKind, place }))
        }}
      />
    )
  }

  if (ateOpen) {
    return (
      <AteSheet
        onSave={(amount) => {
          setAteOpen(false)
          void record(makeEvent('feed', amount === undefined ? undefined : { amount }))
        }}
      />
    )
  }

  return (
    <div className="grid grid-cols-2 gap-4 p-4">
      <button
        type="button"
        className="min-h-24 rounded-lg bg-gray-100 text-2xl font-bold text-gray-900"
        onClick={() => setToiletKind('pee')}
      >
        Pee
      </button>
      <button
        type="button"
        className="min-h-24 rounded-lg bg-gray-100 text-2xl font-bold text-gray-900"
        onClick={() => setToiletKind('poo')}
      >
        Poo
      </button>
      <button
        type="button"
        className="min-h-24 rounded-lg bg-gray-100 text-2xl font-bold text-gray-900"
        onClick={() => setAteOpen(true)}
      >
        Ate
      </button>
      <button
        type="button"
        className="min-h-24 rounded-lg bg-gray-100 text-2xl font-bold text-gray-900"
        onClick={() => void record(makeEvent('wake'))}
      >
        Woke
      </button>
    </div>
  )
}

export default LogButtons
