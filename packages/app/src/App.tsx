import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { allEvents, type StoredEvent } from './db'
import { deleteEvent, replaceEventTime } from './events-ui'
import { pooedToday } from './insights'
import { startLiveUpdates, sync } from './sync'
import { EntrySheet } from './ui/EntrySheet'
import { LogButtons } from './ui/LogButtons'
import { Timeline } from './ui/Timeline'

export default function App() {
  const [selected, setSelected] = useState<StoredEvent | null>(null)
  const events = useLiveQuery(() => allEvents(), [])

  useEffect(() => {
    const stop = startLiveUpdates()
    return stop
  }, [])

  const correct = (newTime: string): void => {
    if (selected === null) return
    const corrected = new Date(newTime)
    if (!Number.isFinite(corrected.getTime())) return

    const event = selected
    setSelected(null)
    void replaceEventTime(event.id, corrected)
      .then(() => sync())
      .catch(() => undefined)
  }

  const remove = (): void => {
    if (selected === null) return
    const event = selected
    setSelected(null)
    void deleteEvent(event.id)
      .then(() => sync())
      .catch(() => undefined)
  }

  const badge =
    events === undefined ? 'Checking…' : pooedToday(events, new Date()) ? 'Yes' : 'No'

  return (
    <main>
      <LogButtons />
      <section aria-label="Pooed today?" className="p-4">
        <h2>Pooed today?</h2>
        <p aria-live="polite" className="text-2xl font-bold">
          {badge}
        </p>
      </section>
      <Timeline onOpen={(event) => setSelected(event)} />
      {selected !== null && (
        <EntrySheet key={selected.id} event={selected} onCorrect={correct} onDelete={remove} />
      )}
    </main>
  )
}
