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
      className="grid gap-3 rounded-2xl bg-honey/40 p-4"
      onSubmit={(submitEvent) => {
        submitEvent.preventDefault()
        if (newTime !== '') onCorrect(newTime)
      }}
    >
      <h2 className="text-lg font-bold text-ink">Correct entry</h2>
      <label htmlFor="entry-time" className="text-sm font-semibold text-ink">
        Time
      </label>
      <input
        id="entry-time"
        name="time"
        type="datetime-local"
        value={newTime}
        onChange={(changeEvent) => setNewTime(changeEvent.target.value)}
        required
        className="rounded-xl border border-ink/30 bg-white px-3 py-2"
      />
      {confirmingDelete ? (
        <>
          <button
            type="button"
            className="rounded-xl border border-ink/30 px-3 py-2 text-ink"
            onClick={() => setConfirmingDelete(false)}
          >
            Keep it
          </button>
          <button
            type="button"
            className="rounded-xl bg-red-600 px-3 py-2 font-bold text-white"
            onClick={onDelete}
          >
            Confirm delete?
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className="rounded-xl border border-ink/30 px-3 py-2 text-ink"
            onClick={onCancel}
          >
            Cancel
          </button>
          <button
            type="button"
            className="rounded-xl px-3 py-2 font-bold text-red-700"
            onClick={() => setConfirmingDelete(true)}
          >
            Delete
          </button>
          <button type="submit" className="rounded-xl bg-honey px-3 py-2 font-bold text-ink-strong">
            Save
          </button>
        </>
      )}
    </form>
  )
}

export default EntrySheet
