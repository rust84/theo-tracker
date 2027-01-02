import type { ToiletPlace } from '@theo/shared'
import { useLiveQuery } from 'dexie-react-hooks'
import type { ReactElement } from 'react'
import { entryAudit } from '../audit'
import { allEvents, type StoredEvent } from '../db'
import { groupEventsByDay } from '../insights'
import { EntrySheet } from './EntrySheet'
import { AteIcon, PeeIcon, PooIcon, SleepIcon, WalkIcon, WokeIcon } from './icons'

type TimelineProps = {
  onOpen: (event: StoredEvent) => void
  editor?: {
    eventId: string
    onCorrect: (newTime: string, newType?: 'sleep' | 'wake') => void
    onDelete: () => void
    onCancel: () => void
  }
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
  if (event.type === 'sleep') return 'Slept'
  if (event.type === 'walk') return 'Walk'
  const details = event.details
  if (details !== undefined && 'kind' in details) return details.kind === 'poo' ? 'Poo' : 'Pee'
  return 'Toilet'
}

function iconFor(event: StoredEvent): ReactElement {
  if (event.type === 'feed') return <AteIcon size={17} />
  if (event.type === 'wake') return <WokeIcon size={17} />
  if (event.type === 'sleep') return <SleepIcon size={17} />
  if (event.type === 'walk') return <WalkIcon size={17} />
  const details = event.details
  return details !== undefined && 'kind' in details && details.kind === 'poo' ? (
    <PooIcon size={17} />
  ) : (
    <PeeIcon size={17} />
  )
}

function placeFor(event: StoredEvent): ToiletPlace | undefined {
  if (event.type !== 'toilet' || event.details === undefined) return undefined
  const details = event.details
  return 'place' in details ? details.place : undefined
}

export function Timeline({ onOpen, editor }: TimelineProps) {
  const events = useLiveQuery(() => allEvents(), [])

  if (events === undefined) return <p>Loading entries…</p>

  const groups = groupEventsByDay(events, new Date())
  if (groups.length === 0) return <p>No entries yet</p>

  return (
    <section aria-label="Timeline" className="mt-4">
      <h2 className="text-sm font-semibold text-ink">Timeline</h2>
      {groups.map((group) => (
        <section key={group.key} className="mt-3">
          <h3 className="text-xs font-bold uppercase tracking-wide text-ink">{group.label}</h3>
          <ul className="mt-1 grid gap-2">
            {group.events.map((event) => {
              const place = placeFor(event)
              return (
                <li key={event.id}>
                  <button
                    type="button"
                    aria-label={`${formatTime(event.time)} ${typeLabel(event)}${
                      place !== undefined ? ` ${placeLabels[place]}` : ''
                    }`}
                    className="flex w-full items-center gap-3 rounded-xl bg-white p-3 text-left shadow-sm"
                    data-event-type={event.type}
                    data-place={place}
                    onClick={() => onOpen(event)}
                  >
                    <span aria-hidden="true">{iconFor(event)}</span>
                    <time dateTime={event.time} className="font-semibold text-ink">
                      {formatTime(event.time)}
                    </time>
                    <span className="text-ink">{typeLabel(event)}</span>
                    {place !== undefined && (
                      <span
                        data-place={place}
                        className={`ml-auto rounded px-2 py-1 text-xs font-bold ${placeClasses[place]}`}
                      >
                        {placeLabels[place]}
                      </span>
                    )}
                  </button>
                  {editor !== undefined && editor.eventId === event.id && (
                    <EntrySheet
                      event={event}
                      audit={entryAudit(events, event)}
                      onCorrect={editor.onCorrect}
                      onDelete={editor.onDelete}
                      onCancel={editor.onCancel}
                    />
                  )}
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
