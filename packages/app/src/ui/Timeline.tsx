import type { ToiletPlace } from '@theo/shared'
import { useLiveQuery } from 'dexie-react-hooks'
import { allEvents, type StoredEvent } from '../db'
import { groupEventsByDay } from '../insights'

type TimelineProps = {
  onOpen: (event: StoredEvent) => void
}

const placeLabels: Record<ToiletPlace, string> = {
  outside: 'Outside',
  pad: 'Pad',
  accident: 'Accident',
}

const placeClasses: Record<ToiletPlace, string> = {
  outside: 'bg-green-600 text-white',
  pad: 'bg-amber-500 text-white',
  accident: 'bg-red-600 text-white',
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function formatTime(value: string): string {
  const date = new Date(value)
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function typeLabel(event: StoredEvent): string {
  if (event.type === 'feed') return 'Ate'
  if (event.type === 'wake') return 'Woke'
  const details = event.details
  if (details !== undefined && 'kind' in details) return details.kind === 'poo' ? 'Poo' : 'Pee'
  return 'Toilet'
}

function iconFor(event: StoredEvent): string {
  if (event.type === 'feed') return '🍽️'
  if (event.type === 'wake') return '🌅'
  const details = event.details
  return details !== undefined && 'kind' in details && details.kind === 'poo' ? '💩' : '💧'
}

function placeFor(event: StoredEvent): ToiletPlace | undefined {
  if (event.type !== 'toilet' || event.details === undefined) return undefined
  const details = event.details
  return 'place' in details ? details.place : undefined
}

export function Timeline({ onOpen }: TimelineProps) {
  const events = useLiveQuery(() => allEvents(), [])

  if (events === undefined) return <p>Loading entries…</p>

  const groups = groupEventsByDay(events, new Date())
  if (groups.length === 0) return <p>No entries yet</p>

  return (
    <section aria-label="Timeline">
      <h2>Timeline</h2>
      {groups.map((group) => (
        <section key={group.label}>
          <h3>{group.label}</h3>
          <ul>
            {group.events.map((event) => {
              const place = placeFor(event)
              return (
                <li key={event.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 rounded-lg p-3 text-left"
                    data-event-type={event.type}
                    data-place={place}
                    onClick={() => onOpen(event)}
                  >
                    <span aria-hidden="true">{iconFor(event)}</span>
                    <time dateTime={event.time}>{formatTime(event.time)}</time>
                    <span>{typeLabel(event)}</span>
                    {place !== undefined && (
                      <span
                        data-place={place}
                        className={`rounded px-2 py-1 text-xs font-bold ${placeClasses[place]}`}
                      >
                        {placeLabels[place]}
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </section>
  )
}

export default Timeline
