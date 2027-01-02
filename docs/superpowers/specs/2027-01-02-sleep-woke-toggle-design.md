# Sleep/Woke Toggle (design)

Date: 2027-01-02
Status: approved (inferred toggle picked in conversation); implementation
plan: `docs/superpowers/plans/2027-01-02-sleep-woke-toggle.md`

## Intent and why

The Nap button logs the moment Theo wakes, but nothing records when he fell
asleep — and its label ("Nap") says neither. One button becomes a Sleep/Woke
toggle that always offers the opposite of his current state, so a single tap
records either end of a nap. Sleep data starts accumulating now (a nap-length
insight becomes possible later), and mis-sequenced entries are fixed by
editing — flipping type and/or time.

## Goals

- One button: moon icon + "Sleep" while he's awake; alarm icon + "Woke" while
  asleep. One tap logs a `sleep` or `wake` event immediately (no sheet),
  offline included.
- Sleep and Woke are separate timeline entries ("Slept" / "Woke").
- Editing a sleep or woke entry can flip its type (sleep ↔ woke) as well as
  correct its time.
- Both phones show the same mode — it derives from the synced event log.

## Non-goals

- No nap pairing, durations, or sleep insights (step 2 — data starts now).
- No type flip for feed/toilet/walk entries.
- No i18n; UK English hardcoded, as today.

## Constraints (existing invariants kept)

- Events are append-only: a type flip, like a time correction, is
  tombstone + replacement (new id, `replacesId` link) — never an update.
- The API validates pushes with the shared zod schema; the DB CHECK
  constraint lists event types, so adding `sleep` needs a migration
  (`002_add_walk_type.sql` pattern).
- Logging stays one-tap, IndexedDB-first; sync never blocks it.

## Approaches

- **Inferred toggle (chosen, Russell's pick).** Mode = opposite of the latest
  non-tombstoned sleep/wake event by event `time`; no such events (or the
  latest is `wake`) → awake → show "Sleep". One tap to log; both phones agree
  once synced; existing history (all wakes) starts the button on "Sleep".
  Cost: an unlogged sleep leaves the button in the wrong mode until fixed by
  editing — which is what the edit flip is for. A manual mode switch was
  rejected: an extra tap whenever wrong, and the phones drift on the mode.
- **One toggling button vs two always-visible buttons.** The request asked for
  a toggle; it keeps the grid at five buttons and one tap per action.
- **Type flip via the existing replacement mechanism (chosen)** vs a new
  correction event kind — rejected: a replacement already carries `type`, so
  a flip is just a replacement with the other type, and the audit chain
  follows `replacesId` regardless of type.

## Decisions

- New event type `'sleep'` (no details, like `wake`/`walk`): `EventType`
  union, a `sleepEventSchema` (`details: z.never().optional()`), both
  discriminated unions (app + wire), `makeEvent` accepts it.
- API: migration `004_add_sleep_type.sql` — drop and re-add the CHECK
  constraint including `'sleep'`. No other API change; push/pull/SSE are
  type-agnostic.
- Inference: a pure function, e.g. `sleepState(events): 'asleep' | 'awake'`
  — latest non-tombstoned sleep/wake by `time` (not arrival order, matching
  the timeline's clock-skew rule); `sleep` → asleep, `wake` or none → awake.
  The button's mode derives from the live store (`useLiveQuery`), so partner
  flips propagate without extra wiring.
- Button: same slot (col-span-2). Sleep mode: new moon `SleepIcon` +
  "Sleep"; Woke mode: existing `WokeIcon` + "Woke". A tap writes
  `makeEvent('sleep')` or `makeEvent('wake')`; the acknowledged "Logged ✓"
  flash and debounce stay as they are. The "Nap" label retires.
- Timeline: `wake` → "Woke" (was "Nap"), `sleep` → "Slept", with WokeIcon /
  moon icon; accessible names "HH:MM Woke" / "HH:MM Slept".
- Edit: the EntrySheet for a sleep/wake entry gains a Sleep/Woke selector
  beside the time input. Save: tombstone the original + write a replacement
  with the chosen type and time (extend `replaceEventTime` with an optional
  new-type parameter, or equivalent); sleep and wake carry no details, so
  nothing else carries over. A save that changes neither time nor type is a
  no-op. Delete unchanged. The audit line is unchanged — it follows the
  `replacesId` chain whatever the types.
- Offline divergence is accepted: if both owners tap Sleep while offline,
  two sleep events exist and the button stays on "Woke" until someone edits
  or deletes. Not deduplicated automatically.

## Left to the builder

- Selector styling in the EntrySheet (segmented control vs two buttons) and
  the moon SVG's exact shape; optionally a distinct soft tone for Sleep mode
  consistent with the visual-redesign palette.
- Wiring the mode into `LogButtons` (prop from `App` vs `useLiveQuery`
  inside).
- Test naming; update any tests pinning the old "Nap" label; no e2e changes
  required (existing cross-device spec should stay green).
