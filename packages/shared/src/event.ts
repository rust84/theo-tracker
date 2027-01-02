export type EventType = 'feed' | 'toilet' | 'sleep' | 'wake' | 'walk'
export type ToiletKind = 'pee' | 'poo'
export type ToiletPlace = 'outside' | 'pad' | 'accident'

export interface ToiletDetails {
  kind: ToiletKind
  place: ToiletPlace
}

export interface FeedDetails {
  amount?: string
}

export interface AppEvent {
  id: string
  replacesId?: string
  type: EventType
  time: string
  loggedAt: string
  tombstoned: boolean
  details?: ToiletDetails | FeedDetails
}

export interface WireEvent extends AppEvent {
  seq: number
  author: string
  householdId: string
}

export function makeEvent(
  type: EventType,
  details?: ToiletDetails | FeedDetails,
  now: Date = new Date(),
  idFactory: () => string = () => crypto.randomUUID(),
): AppEvent {
  const timestamp = now.toISOString()
  const event: AppEvent = {
    id: idFactory(),
    type,
    time: timestamp,
    loggedAt: timestamp,
    tombstoned: false,
  }

  if (details !== undefined) {
    event.details = details
  }

  return event
}

export { eventBatchSchema, wireEventSchema } from './schema'
