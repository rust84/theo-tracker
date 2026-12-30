import { useState } from 'react'
import type { StoredEvent } from '../db'

type EntrySheetProps = {
  event: StoredEvent
  onCorrect: (newTime: string) => void
  onDelete: () => void
  onCancel: () => void
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function toDateTimeLocal(value: string): string {
  const date = new Date(value)
  if (!Number.isFinite(date.getTime())) return ''

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function EntrySheet({ event, onCorrect, onDelete, onCancel }: EntrySheetProps) {
  const [newTime, setNewTime] = useState(() => toDateTimeLocal(event.time))
  const [confirmingDelete, setConfirmingDelete] = useState(false)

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
      {confirmingDelete ? (
        <>
          <button type="button" onClick={() => setConfirmingDelete(false)}>
            Keep it
          </button>
          <button type="button" onClick={onDelete}>
            Confirm delete?
          </button>
        </>
      ) : (
        <>
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" onClick={() => setConfirmingDelete(true)}>
            Delete
          </button>
          <button type="submit">Save</button>
        </>
      )}
    </form>
  )
}

export default EntrySheet
