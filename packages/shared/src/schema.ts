import { z } from 'zod'
import type { AppEvent, WireEvent } from './event'

const eventFields = {
  id: z.uuid(),
  replacesId: z.uuid().optional(),
  time: z.iso.datetime(),
  loggedAt: z.iso.datetime(),
  tombstoned: z.boolean(),
}

const toiletDetailsSchema = z.object({
  kind: z.enum(['pee', 'poo']),
  place: z.enum(['outside', 'pad', 'accident']),
})

const feedDetailsSchema = z.object({
  amount: z.string().optional(),
})

const toiletEventSchema = z.object({
  ...eventFields,
  type: z.literal('toilet'),
  details: toiletDetailsSchema,
})

const feedEventSchema = z.object({
  ...eventFields,
  type: z.literal('feed'),
  details: feedDetailsSchema.optional(),
})

const wakeEventSchema = z.object({
  ...eventFields,
  type: z.literal('wake'),
  details: z.never().optional(),
})

const sleepEventSchema = z.object({
  ...eventFields,
  type: z.literal('sleep'),
  details: z.never().optional(),
})

const walkEventSchema = z.object({
  ...eventFields,
  type: z.literal('walk'),
  details: z.never().optional(),
})

const appEventSchema = z.discriminatedUnion('type', [
  toiletEventSchema,
  feedEventSchema,
  sleepEventSchema,
  wakeEventSchema,
  walkEventSchema,
])

const wireFields = {
  seq: z.number(),
  author: z.string(),
  householdId: z.string(),
}

export const wireEventSchema: z.ZodType<WireEvent> = z.discriminatedUnion('type', [
  toiletEventSchema.extend(wireFields),
  feedEventSchema.extend(wireFields),
  sleepEventSchema.extend(wireFields),
  wakeEventSchema.extend(wireFields),
  walkEventSchema.extend(wireFields),
])

export const eventBatchSchema: z.ZodType<{ events: AppEvent[] }> = z.object({
  events: z.array(appEventSchema),
})
