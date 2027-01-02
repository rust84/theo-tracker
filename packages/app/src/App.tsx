import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState } from 'react'
import { allEvents, type StoredEvent } from './db'
import { deleteEvent, replaceEvent } from './events-ui'
import { pooedToday } from './insights'
import { startLiveUpdates, sync } from './sync'
import { InstallHint } from './ui/InstallHint'
import { LogButtons } from './ui/LogButtons'
import { Timeline } from './ui/Timeline'

export default function App() {
  const [selected, setSelected] = useState<StoredEvent | null>(null)
  // A tick forces the badge to recompute after local midnight.
  const [, setMidnightTick] = useState(0)
  const events = useLiveQuery(() => allEvents(), [])

  useEffect(() => {
    const stop = startLiveUpdates()
    return stop
  }, [])

  useEffect(() => {
    if (selected === null || events === undefined) return
    const current = events.find((event) => event.id === selected.id)
    if (current === undefined || current.tombstoned) setSelected(null)
  }, [events, selected])

  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout> | undefined
    const scheduleRollover = (): void => {
      const now = new Date()
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
      timeout = setTimeout(() => {
        setMidnightTick((tick) => tick + 1)
        scheduleRollover()
      }, Math.max(0, nextMidnight.getTime() - now.getTime()))
    }

    scheduleRollover()
    return () => {
      if (timeout !== undefined) clearTimeout(timeout)
    }
  }, [])

  const correct = (newTime: string, newType?: 'sleep' | 'wake'): void => {
    if (selected === null) return
    const corrected = new Date(newTime)
    if (!Number.isFinite(corrected.getTime())) return

    const event = selected
    setSelected(null)
    void replaceEvent(event.id, corrected, newType)
      .then(() => {
        void sync().catch(() => undefined)
      })
      .catch((error: unknown) => {
        console.error('Failed to correct entry', error)
      })
  }

  const remove = (): void => {
    if (selected === null) return
    const event = selected
    setSelected(null)
    void deleteEvent(event.id)
      .then(() => {
        void sync().catch(() => undefined)
      })
      .catch((error: unknown) => {
        console.error('Failed to delete entry', error)
      })
  }

  const badge =
    events === undefined ? 'Checking…' : pooedToday(events, new Date()) ? 'Yes' : 'No'


  return (
    <main className="min-h-screen bg-cream p-4 max-w-md mx-auto">
      <section
        aria-label="Pooed today?"
        className={`rounded-2xl px-4 py-3 mb-4 flex items-center justify-between ${
          badge === 'Yes' ? 'bg-green-600 text-white' : 'bg-honey/60 text-ink-strong'
        }`}
      >
        <h2 className="text-sm font-semibold">Pooed today?</h2>
        <p aria-live="polite" className="text-2xl font-bold">
          {badge}
        </p>
      </section>
      <div className={selected !== null ? 'hidden' : ''}>
        <LogButtons />
      </div>
      <InstallHint />
      <Timeline
        onOpen={(event) => setSelected(event)}
        editor={
          selected === null
            ? undefined
            : {
                eventId: selected.id,
                onCorrect: correct,
                onDelete: remove,
                onCancel: () => setSelected(null),
              }
        }
      />
    </main>
  )
}
