import type { StoredEvent } from './db'

export type DayGroup = {
  key: string
  label: string
  events: StoredEvent[]
}

type DayBucket = {
  key: string
  date: Date
  events: StoredEvent[]
}

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function formatDay(date: Date): string {
  return `${weekdays[date.getDay()]} ${date.getDate()} ${months[date.getMonth()]}`
}

function isPoo(event: StoredEvent): boolean {
  if (event.tombstoned || event.type !== 'toilet' || event.details === undefined) return false
  const details = event.details
  return 'kind' in details && details.kind === 'poo'
}

export function pooedToday(events: StoredEvent[], now: Date): boolean {
  const localMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()

  return events.some((event) => {
    if (!isPoo(event)) return false
    const time = new Date(event.time).getTime()
    // Device clock skew is trusted, so a future-dated poo still counts today.
    return Number.isFinite(time) && time >= localMidnight
  })
}

export function sleepState(events: StoredEvent[]): 'asleep' | 'awake' {
  let latest: StoredEvent | undefined
  let latestTime = -Infinity

  for (const event of events) {
    if (event.tombstoned || (event.type !== 'sleep' && event.type !== 'wake')) continue
    const time = Date.parse(event.time)
    if (!Number.isFinite(time)) continue
    if (time > latestTime) {
      latestTime = time
      latest = event
    }
  }

  return latest?.type === 'sleep' ? 'asleep' : 'awake'
}

export function groupEventsByDay(events: StoredEvent[], now: Date): DayGroup[] {
  const buckets = new Map<string, DayBucket>()

  for (const event of events) {
    if (event.tombstoned) continue
    const date = new Date(event.time)
    if (!Number.isFinite(date.getTime())) continue

    const key = dayKey(date)
    const bucket = buckets.get(key)
    if (bucket === undefined) {
      buckets.set(key, { key, date, events: [event] })
    } else {
      bucket.events.push(event)
    }
  }

  const todayKey = dayKey(now)
  const yesterdayKey = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))

  return Array.from(buckets.values())
    .sort((a, b) => b.key.localeCompare(a.key))
    .map((bucket) => ({
      key: bucket.key,
      label:
        bucket.key === todayKey
          ? 'Today'
          : bucket.key === yesterdayKey
            ? 'Yesterday'
            : formatDay(bucket.date),
      events: [...bucket.events].sort((a, b) => Date.parse(b.time) - Date.parse(a.time)),
    }))
}
