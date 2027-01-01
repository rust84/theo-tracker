import { useState } from 'react'
import type { EntryAudit } from '../audit'
import type { StoredEvent } from '../db'
import { displayName, formatAuditTimestamp } from '../display'

type EntrySheetProps = {
  event: StoredEvent
  audit?: EntryAudit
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

function formatAuditLine(audit: EntryAudit | undefined): string {
  if (audit === undefined) return ''
  return [
    audit.creator === undefined
      ? undefined
      : `Created by ${displayName(audit.creator.author)} at ${formatAuditTimestamp(audit.creator.loggedAt)}`,
    audit.modifier === undefined
      ? undefined
      : `Last modified by ${displayName(audit.modifier.author)} at ${formatAuditTimestamp(audit.modifier.loggedAt)}`,
  ]
    .filter((part): part is string => part !== undefined)
    .join(' · ')
}

export function EntrySheet({ event, audit, onCorrect, onDelete, onCancel }: EntrySheetProps) {
  const [newTime, setNewTime] = useState(() => toDateTimeLocal(event.time))
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const auditLine = formatAuditLine(audit)

  return (
    <form
      className="grid gap-3 rounded-2xl bg-honey/40 p-4"
      onSubmit={(submitEvent) => {
        submitEvent.preventDefault()
        if (newTime !== '') onCorrect(newTime)
      }}
    >
      <h2 className="text-lg font-bold text-ink">Correct entry</h2>
      {auditLine !== '' && <p className="text-xs text-ink/70">{auditLine}</p>}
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
