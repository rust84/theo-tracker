import { useState } from 'react'
import type { StoredEvent } from '../db'

type EntrySheetProps = {
  event: StoredEvent
  onCorrect: (newTime: string) => void
  onDelete: () => void
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function toDateTimeLocal(value: string): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ''

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function EntrySheet({ event, onCorrect, onDelete }: EntrySheetProps) {
  const [newTime, setNewTime] = useState(() => toDateTimeLocal(event.time))

  return (
    <form
      onSubmit={(submitEvent) => {
        submitEvent.preventDefault()
        if (newTime !== '') onCorrect(newTime)
      }}
    >
      <h2>Correct entry</h2>
      <label htmlFor="entry-time">Time</label>
      <input
        id="entry-time"
        name="time"
        type="datetime-local"
        value={newTime}
        onChange={(changeEvent) => setNewTime(changeEvent.target.value)}
        required
      />
      <button type="button" onClick={onDelete}>
        Delete
      </button>
      <button type="submit">Save</button>
    </form>
  )
}

export default EntrySheet
