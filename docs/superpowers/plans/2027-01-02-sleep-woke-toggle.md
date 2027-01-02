# Sleep/Woke Toggle Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Turn the Nap button into a Sleep/Woke toggle that logs separate `sleep` and `wake` events — mode inferred from the timeline — and lets an edit flip an entry between sleep and woke.

**Architecture:** The shared zod schema and the API's DB CHECK gain a details-free `sleep` event type (migration `004`). The app derives `sleepState(events)` from the latest non-tombstoned sleep/wake event by event time and renders the opposite on the old Nap slot: moon + "Sleep" while awake, alarm + "Woke" while asleep. Edits gain a Sleep/Woke selector whose flips ride the existing tombstone + replacement correction machinery (new id + `replacesId`, outbox, audit chain untouched).

**Tech Stack:** pnpm workspaces, TypeScript strict, zod 4, React 19 + Vite + Tailwind 4, Dexie 4 + dexie-react-hooks, Hono 4 + node-postgres, Vitest (+ @testing-library/react, user-event, fake-indexeddb, jsdom).

**Spec:** `docs/superpowers/specs/2027-01-02-sleep-woke-toggle-design.md`

## Global Constraints

- UK English, exact user-facing copy: button labels **Sleep** / **Woke** (flash stays **Logged ✓**); timeline labels **Slept** / **Woke**; the word "Nap" disappears from source and tests.
- `sleep` events carry no details: zod `details: z.never().optional()`, like `wake`/`walk`.
- Events are append-only: a flip, like a time correction, is tombstone + replacement — new UUID, `replacesId` link, replacement `syncState: 'pending'`; never an in-place update; the tombstone keeps `replacesId` and the local `author`.
- `sleepState` reads the latest **non-tombstoned** sleep/wake event by event **`time`** (not arrival or array order); none, or latest is `wake` → awake.
- Logging stays one-tap, IndexedDB-first; `void sync()` fire-and-forget, never awaited by the UI.
- The button's mode derives from the live store via `useLiveQuery(() => allEvents())`, so partner flips propagate without extra wiring.
- API migration `004_add_sleep_type.sql` re-adds `events_type_check` including `'sleep'` (002's drop/re-add pattern); migrations apply in filename order.
- API tests need the compose database: `docker compose -f packages/api/docker-compose.test.yml up -d` (postgres on localhost:54329).
- pnpm, Node 22, all packages TypeScript strict.

Task order is 1 → 2 → 3 → 4 → 5. Task 2 touches only `packages/api` and may run any time after Task 1; Tasks 4 and 5 need Task 3's exports.

## Review Focus

- **A `sleep` event with details must be rejected end-to-end** — shared zod throws, API answers 400, the DB CHECK stays the only writer-side guard. Pinned: Task 1 (schema rejects details), Task 2 (push 400).
- **Inference must ignore tombstoned sleep/wake events** — a deleted sleep must not pin the button on Woke. Pinned: Task 3 (`ignores tombstoned events`).
- **Inference must use event time, not arrival order** — a partner's earlier-dated wake pulled after a later sleep must not flip the state (clock-skew pin). Pinned: Task 3 (`uses event time, not array order`).
- **A flip must write even when the time is unchanged; a save that changes nothing must write nothing.** Pinned: Task 5 (both flip tests + the no-op test).
- **The button's mode must re-derive from the store** — after a local tap and after a partner's pulled sleep. Pinned: Task 4 (seeded wake test + pulled-flip test).

---

### Task 1: shared — `sleep` event type

**Files:**
- Modify: `packages/shared/src/event.ts`, `packages/shared/src/schema.ts`
- Test: `packages/shared/test/schema.test.ts`

**Interfaces:**
- Produces: `export type EventType = 'feed' | 'toilet' | 'sleep' | 'wake' | 'walk'` (`event.ts:1`); a `sleepEventSchema` identical in shape to `wakeEventSchema`, present in **both** discriminated unions (`appEventSchema` and `wireEventSchema`); `makeEvent('sleep')` therefore valid with no details.

- [ ] **Step 1: Write the failing tests** — append to the `describe` in `packages/shared/test/schema.test.ts`:

```ts
it('accepts a sleep wire event without details', () =>
  expect(() => wireEventSchema.parse({ ...validWire, type: 'sleep', details: undefined })).not.toThrow())
it('rejects details on a sleep event', () =>
  expect(() => wireEventSchema.parse({ ...validWire, type: 'sleep', details: { kind: 'poo', place: 'outside' } })).toThrow())
it('makeEvent stamps a sleep event like a wake event', () => {
  const e = makeEvent('sleep', undefined, new Date('2027-01-02T06:50:00Z'), () => 'fixed-id')
  expect(e).toMatchObject({ id: 'fixed-id', type: 'sleep', tombstoned: false,
    time: '2027-01-02T06:50:00.000Z', loggedAt: '2027-01-02T06:50:00.000Z' })
})
```

- [ ] **Step 2: Run to verify failure**

Run: `pnpm -C packages/shared test`
Expected: FAIL — the three new tests (unknown type / wrong type).

- [ ] **Step 3: Implement** — `event.ts`: add `'sleep'` to the `EventType` union. `schema.ts`: add `sleepEventSchema` (same shape as `wakeEventSchema` with `type: z.literal('sleep')`) and include it in both discriminated unions. `makeEvent` needs no change — the widened union covers it.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm -C packages/shared test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src/event.ts packages/shared/src/schema.ts packages/shared/test/schema.test.ts
git commit -m "shared: sleep event type"
```

### Task 2: API — migration `004` admits `sleep`

**Files:**
- Create: `packages/api/src/migrations/004_add_sleep_type.sql`
- Test: `packages/api/test/migrate.test.ts`, `packages/api/test/events-push.test.ts`

**Interfaces:**
- Consumes: Task 1's schemas — the push route validates bodies with the shared `eventBatchSchema`, so no route code changes.
- Produces: the `events` CHECK constraint admits `'sleep'`; `POST /api/events/batch` saves sleep events (200 with seq) and rejects sleep-with-details (400). No API source changes.

- [ ] **Step 1: Start the test database (if not already up)**

Run: `docker compose -f packages/api/docker-compose.test.yml up -d`
Expected: container healthy.

- [ ] **Step 2: Write the failing tests**

In `migrate.test.ts`, inside the `describe`:

```ts
it("allows 'sleep' in the events type check", async () => {
  const result = await db!.query<{ constraint_definition: string }>(`
    SELECT pg_get_constraintdef(oid) AS constraint_definition
    FROM pg_constraint
    WHERE conname = 'events_type_check'
  `)
  expect(result.rows[0]?.constraint_definition).toContain("'sleep'")
})
```

In `events-push.test.ts` (reuse the file's `makeEvent`, `pushEvents`, `postBatch` helpers):

```ts
it('saves a sleep event and rejects one with details', async () => {
  const sleep = makeEvent({ type: 'sleep' })
  const saved = await pushEvents([sleep])
  expect(saved.map(({ id }) => id)).toEqual([sleep.id])
  const stored = await db!.query<{ type: string }>('SELECT type FROM events WHERE id = $1', [sleep.id])
  expect(stored.rows[0]?.type).toBe('sleep')

  const rejected = await postBatch({
    events: [makeEvent({ type: 'sleep', details: { kind: 'poo', place: 'outside' } })],
  })
  expect(rejected.status).toBe(400)
})
```

- [ ] **Step 3: Run to verify failure**

Run: `pnpm -C packages/api test`
Expected: the two new tests FAIL (constraint lacks `'sleep'`; push rejects `sleep`).

- [ ] **Step 4: Implement `packages/api/src/migrations/004_add_sleep_type.sql`** — exactly 002's pattern:

```sql
ALTER TABLE events DROP CONSTRAINT events_type_check;
ALTER TABLE events ADD CONSTRAINT events_type_check CHECK (type IN ('feed','toilet','sleep','wake','walk'));
```

- [ ] **Step 5: Run to verify pass**

Run: `pnpm -C packages/api test`
Expected: PASS (all, including the pre-existing suite).

- [ ] **Step 6: Commit**

```bash
git add packages/api/src/migrations/004_add_sleep_type.sql packages/api/test/migrate.test.ts packages/api/test/events-push.test.ts
git commit -m "api: allow sleep events in the type check"
```

### Task 3: app — `sleepState`, moon icon, timeline labels

**Files:**
- Modify: `packages/app/src/insights.ts`, `packages/app/src/ui/icons.tsx`, `packages/app/src/ui/Timeline.tsx`
- Test: `packages/app/test/insights.test.ts`, `packages/app/test/icons.test.tsx`, `packages/app/test/timeline.test.tsx`

**Interfaces:**
- Consumes: `StoredEvent` from `packages/app/src/db.ts`.
- Produces: `export function sleepState(events: StoredEvent[]): 'asleep' | 'awake'` in `insights.ts` — latest non-tombstoned sleep/wake by event `time`; `sleep` → `'asleep'`, `wake` or none → `'awake'`. `export function SleepIcon({ size = 30 }: IconProps)` in `icons.tsx`. Timeline: `wake` → label **Woke** / `WokeIcon`, `sleep` → label **Slept** / `SleepIcon` (accessible names "HH:MM Woke" / "HH:MM Slept").

- [ ] **Step 1: Write the failing tests**

`insights.test.ts` — a new `describe('sleepState', ...)` after the `pooedToday` block (the file's `localTime` helper is available):

```ts
import { pooedToday, sleepState } from '../src/insights'

const sleepEntry = (overrides: Partial<StoredEvent> = {}): StoredEvent => ({
  id: '31000000-0000-4000-8000-000000000001',
  type: 'sleep',
  time: localTime(29, 6, 0),
  loggedAt: localTime(29, 6, 0),
  tombstoned: false,
  ...overrides,
})
const wakeEntry = (overrides: Partial<StoredEvent> = {}): StoredEvent => ({
  ...sleepEntry({ id: '31000000-0000-4000-8000-000000000002', ...overrides }),
  type: 'wake',
})

it('is awake with no sleep or wake events', () => expect(sleepState([poo()], now)).toBe('awake'))
it('is awake when the latest event is a wake', () =>
  expect(sleepState([sleepEntry(), wakeEntry({ time: localTime(29, 7, 0), loggedAt: localTime(29, 7, 0) })])).toBe('awake'))
it('is asleep when the latest event is a sleep', () =>
  expect(sleepState([wakeEntry(), sleepEntry({ time: localTime(29, 7, 0), loggedAt: localTime(29, 7, 0) })])).toBe('asleep'))
it('ignores tombstoned events', () => expect(sleepState([sleepEntry({ tombstoned: true })])).toBe('awake'))
it('uses event time, not array order', () => {
  expect(sleepState([wakeEntry({ time: localTime(29, 7, 0), loggedAt: localTime(29, 7, 0) }), sleepEntry()])).toBe('awake')
  expect(sleepState([sleepEntry({ time: localTime(29, 7, 0), loggedAt: localTime(29, 7, 0) }), wakeEntry()])).toBe('asleep')
})
```

`icons.test.tsx` — add `SleepIcon` to the import and to the render loop (rename the test to "renders the icon set as decorative svg" since it becomes five).

`timeline.test.tsx`:

```ts
it('renders a sleep entry with the Slept label', async () => {
  await addPendingEvent(makeEvent({ type: 'sleep', time: localTime(29, 8, 5), loggedAt: localTime(29, 8, 5) }))
  render(<Timeline onOpen={() => undefined} />)
  expect(await screen.findByRole('button', { name: '08:05 Slept' })).toBeTruthy()
})
```

Also update the existing accessible-name assertion around line 272 from `'06:50 Nap'` to `'06:50 Woke'`.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm -C packages/app test`
Expected: the new sleepState/icon/Slept tests FAIL; the updated `'06:50 Woke'` assertion FAILs.

- [ ] **Step 3: Implement**

- `insights.ts`: add `sleepState` — one pass keeping the max-`Date.parse(event.time)` entry among non-tombstoned sleep/wake events (skip non-finite times); return `'asleep'` iff that entry's type is `'sleep'`.
- `icons.tsx`: add `SleepIcon` — a crescent moon in the warm palette (`fill #F2C879`, `stroke #8B5E34`, strokeWidth ~1.6) plus two small star dots (`#E8A161`), drawn in the `0 0 24 24` viewBox via the file's `iconProps` helper. Exact crescent shape is free.
- `Timeline.tsx`: `typeLabel` — `wake` → `'Woke'`, add `sleep` → `'Slept'`; `iconFor` — add `sleep` → `<SleepIcon size={17} />` (import it).

- [ ] **Step 4: Run to verify pass**

Run: `pnpm -C packages/app test`
Expected: PASS (log-buttons tests still pass — the button still says "Nap" until Task 4).

- [ ] **Step 5: Commit**

```bash
git add packages/app/src/insights.ts packages/app/src/ui/icons.tsx packages/app/src/ui/Timeline.tsx packages/app/test/insights.test.ts packages/app/test/icons.test.tsx packages/app/test/timeline.test.tsx
git commit -m "app: sleep state, moon icon, Slept/Woke timeline labels"
```

### Task 4: app — the Sleep/Woke toggle button

**Files:**
- Modify: `packages/app/src/ui/LogButtons.tsx`
- Test: `packages/app/test/log-buttons.test.tsx`, `packages/app/test/app.test.tsx`

**Interfaces:**
- Consumes: `sleepState` (Task 3), `SleepIcon` (Task 3), `makeEvent` (`@theo/shared`), `allEvents` (`../db`), `useLiveQuery` (`dexie-react-hooks`).
- Produces: the old Nap slot (col-span-2, `bg-woke-soft`) renders the toggle — awake: `SleepIcon` + **Sleep**; asleep: `WokeIcon` + **Woke**; a tap writes `makeEvent(asleep ? 'wake' : 'sleep')` immediately (no sheet). The `LogButton` union's `'woke'` key becomes `'sleep'` (slot identifier for pending/acknowledged). The `onLogged` prop, "Logged ✓" flash, debounce and failure handling are unchanged.

- [ ] **Step 1: Write the failing tests** — in `log-buttons.test.tsx`:

Update the exact-labels test and every `'Nap'` lookup (lines 43, 110, 146, 157–166) to `'Sleep'`, so the list becomes `['Pee', 'Poo', 'Ate', 'Sleep', 'Walk']`. Replace the old wake test with:

```ts
it('sleep writes a sleep event immediately (no sheet)', async () => {
  const user = userEvent.setup()
  render(<LogButtons onLogged={() => undefined} />)

  await user.click(screen.getByRole('button', { name: 'Sleep' }))

  await waitFor(async () => {
    expect(await allEvents()).toHaveLength(1)
  })
  const [event] = await allEvents()
  expect(event.type).toBe('sleep')
  expect(event.details).toBeUndefined()
  expect(screen.queryByRole('button', { name: 'Save' })).toBeNull()
  expect(syncMock).toHaveBeenCalledTimes(1)
})

it('woke writes a wake event while he is asleep', async () => {
  const user = userEvent.setup()
  await addPendingEvent({
    id: '51000000-0000-4000-8000-000000000001',
    type: 'sleep',
    time: new Date().toISOString(),
    loggedAt: new Date().toISOString(),
    tombstoned: false,
  })
  render(<LogButtons onLogged={() => undefined} />)

  await user.click(await screen.findByRole('button', { name: 'Woke' }))

  await waitFor(async () => {
    expect((await allEvents()).filter((event) => event.type === 'wake')).toHaveLength(1)
  })
})

it('a pulled partner sleep flips the button to Woke', async () => {
  render(<LogButtons />)
  expect(await screen.findByRole('button', { name: 'Sleep' })).toBeTruthy()

  await upsertPulled([{
    id: '52000000-0000-4000-8000-000000000002',
    type: 'sleep',
    time: new Date().toISOString(),
    loggedAt: new Date().toISOString(),
    tombstoned: false,
    seq: 1,
    author: 'alice',
    householdId: 'theo',
  }])

  expect(await screen.findByRole('button', { name: 'Woke' })).toBeTruthy()
})
```

(`upsertPulled` is imported from `../src/db`.)

Also update `app.test.tsx` (~line 90): the assertion that "Nap" is absent from `main` while an entry is being edited becomes `'Sleep'` — it keeps the hide-while-editing intent meaningful.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm -C packages/app test`
Expected: the updated/new button tests FAIL (no 'Sleep'/'Woke' buttons yet).

- [ ] **Step 3: Implement `LogButtons.tsx`**

- Add `const events = useLiveQuery(() => allEvents(), [])` and `const asleep = events !== undefined && sleepState(events) === 'asleep'` (while the query loads, default awake → 'Sleep').
- Rename the `'woke'` key of `LogButton`/`buttonStyles` to `'sleep'`; the slot's icon moves out of `buttonStyles` into JSX because it is mode-dependent: `{asleep ? <WokeIcon /> : <SleepIcon />}`.
- The slot's label: `{acknowledged === 'sleep' ? 'Logged ✓' : asleep ? 'Woke' : 'Sleep'}`; its `onClick`: `() => void record(makeEvent(asleep ? 'wake' : 'sleep'), 'sleep')`. Everything else about the slot (col-span-2, `bg-woke-soft`, disabled/ring classes) is unchanged.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm -C packages/app test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/app/src/ui/LogButtons.tsx packages/app/test/log-buttons.test.tsx packages/app/test/app.test.tsx
git commit -m "app: sleep/woke toggle button"
```

### Task 5: app — flip sleep/woke when editing an entry

**Files:**
- Modify: `packages/app/src/events-ui.ts`, `packages/app/src/ui/EntrySheet.tsx`, `packages/app/src/ui/Timeline.tsx`, `packages/app/src/App.tsx`
- Test: `packages/app/test/timeline.test.tsx`

**Interfaces:**
- Consumes: the existing correction flow (tombstone + replacement, `replacesId`, outbox drain).
- Produces:
  - `events-ui.ts`: `export async function replaceEvent(id: string, newTime: Date, newType?: 'sleep' | 'wake'): Promise<void>` — **replaces `replaceEventTime`** (update its callers). Body: today's, plus a no-op guard (return before writing) when `(newType === undefined || newType === stored.type)` and `newTime.getTime() === Date.parse(stored.time)`; the replacement's `type` is `newType ?? stored.type`. `newType` is only ever passed for sleep/wake entries (the selector renders only there); the function does not defend other combinations.
  - `EntrySheet`: props gain `onCorrect: (newTime: string, newType?: 'sleep' | 'wake') => void`. For `event.type` `'sleep' | 'wake'`, a two-button selector labelled exactly **Sleep** and **Woke** (`aria-pressed` = selected, default = the event's type) renders above the time input; Save submits `(newTime, selectedType)`. Other entry types render no selector and submit `(newTime, undefined)`.
  - `Timeline`'s `editor.onCorrect` and `App`'s `correct` handler carry the same signature through to `replaceEvent(event.id, corrected, newType)`.

- [ ] **Step 1: Write the failing tests** — in `timeline.test.tsx` (rename the `replaceEventTime` import to `replaceEvent` everywhere; the pre-existing correction tests keep passing because they change the time):

```ts
it('flipping a sleep entry to woke tombstones the original and writes a woke replacement', async () => {
  const original = makeWireEvent({ id: correctionId, type: 'sleep', seq: 12, author: 'alice' })
  await upsertPulled([original])

  await replaceEvent(original.id, new Date(2026, 11, 29, 9, 15), 'wake')

  const rows = await allEvents()
  expect(rows).toHaveLength(2)
  expect(await db.events.get(original.id)).toMatchObject({
    type: 'sleep', tombstoned: true, syncState: 'pending', author: 'alice',
  })
  const replacement = rows.find((event) => event.id !== original.id)
  if (replacement === undefined) throw new Error('replacement was not written')
  expect(replacement).toMatchObject({
    replacesId: original.id, type: 'wake', tombstoned: false, syncState: 'pending',
    time: new Date(2026, 11, 29, 9, 15).toISOString(),
  })
})

it('a flip with the time unchanged still replaces', async () => {
  const original = makeWireEvent({ id: correctionId, type: 'sleep', seq: 12, author: 'alice' })
  await upsertPulled([original])

  await replaceEvent(original.id, new Date(original.time), 'wake')

  expect(await allEvents()).toHaveLength(2)
  expect(await db.events.get(original.id)).toMatchObject({ tombstoned: true })
})

it('saving with neither time nor type changed writes nothing', async () => {
  const original = makeWireEvent({ id: correctionId, type: 'sleep', seq: 12, author: 'alice' })
  await upsertPulled([original])

  await replaceEvent(original.id, new Date(original.time))
  await replaceEvent(original.id, new Date(original.time), 'sleep')

  expect(await allEvents()).toHaveLength(1)
  expect(await db.events.get(original.id)).toMatchObject({ tombstoned: false })
})
```

And EntrySheet behaviour tests (follow the file's existing editor-rendering pattern, with `onCorrect: vi.fn()`):

```ts
it('shows a Sleep/Woke selector only on sleep and wake entries', async () => {
  const sleep = makeWireEvent({ id: correctionId, type: 'sleep', seq: 12, author: 'alice' })
  await upsertPulled([sleep])
  render(<Timeline onOpen={() => undefined} editor={{ eventId: sleep.id,
    onCorrect: vi.fn(), onDelete: () => undefined, onCancel: () => undefined }} />)

  const wokeButton = await screen.findByRole('button', { name: 'Woke' })
  expect(wokeButton.getAttribute('aria-pressed')).toBe('false')
  expect(screen.getByRole('button', { name: 'Sleep' }).getAttribute('aria-pressed')).toBe('true')
})

it('saving a flipped entry calls onCorrect with the new type', async () => {
  const sleep = makeWireEvent({ id: correctionId, type: 'sleep', seq: 12, author: 'alice' })
  await upsertPulled([sleep])
  const onCorrect = vi.fn()
  render(<Timeline onOpen={() => undefined} editor={{ eventId: sleep.id,
    onCorrect, onDelete: () => undefined, onCancel: () => undefined }} />)

  await screen.findByRole('button', { name: 'Woke' })
  fireEvent.click(screen.getByRole('button', { name: 'Woke' }))
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))

  expect(onCorrect).toHaveBeenCalledWith(expect.any(String), 'wake')
})

it('renders no selector on a feed entry', async () => {
  const feed = makeWireEvent({ id: correctionId, type: 'feed', seq: 12, author: 'alice' })
  await upsertPulled([feed])
  render(<Timeline onOpen={() => undefined} editor={{ eventId: feed.id,
    onCorrect: vi.fn(), onDelete: () => undefined, onCancel: () => undefined }} />)
  await screen.findByText('Correct entry')

  expect(screen.queryByRole('button', { name: 'Sleep' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Woke' })).toBeNull()
})
```

(`fireEvent` is already imported in this test file.) Also keep the audit pin: render the flipped replacement's editor (as the existing "keeps the creator audit line" test does) and assert `Created by alice` still appears.

- [ ] **Step 2: Run to verify failure**

Run: `pnpm -C packages/app test`
Expected: the new flip/selector tests FAIL (`replaceEvent` doesn't exist; no selector).

- [ ] **Step 3: Implement**

- `events-ui.ts`: rename `replaceEventTime` → `replaceEvent`, add the optional `newType` param and the no-op guard; the replacement's `type` becomes `newType ?? stored.type`. The details-carrying line is untouched — sleep/wake events never have details.
- `EntrySheet.tsx`: selector state `useState<'sleep' | 'wake'>` initialised from `event.type` when it is sleep/wake (else the selector doesn't render); two buttons with `aria-pressed`, styled like the existing secondary buttons (selected: `bg-honey font-bold`); `onSubmit` calls `onCorrect(newTime, newType)` where `newType` is the selection for sleep/wake entries and `undefined` otherwise.
- `Timeline.tsx`: widen the `editor.onCorrect` type to `(newTime: string, newType?: 'sleep' | 'wake') => void`.
- `App.tsx`: `correct` becomes `(newTime: string, newType?: 'sleep' | 'wake') => void` and calls `replaceEvent(event.id, corrected, newType)`.

- [ ] **Step 4: Run to verify pass**

Run: `pnpm -C packages/app test && pnpm -C packages/app build`
Expected: PASS — the build's typecheck is the gate that the four signature changes agree.

- [ ] **Step 5: Run the whole workspace suite**

Run (test DB from Task 2 still up): `pnpm test`
Expected: PASS across shared, api and app.

- [ ] **Step 6: Commit**

```bash
git add packages/app/src/events-ui.ts packages/app/src/ui/EntrySheet.tsx packages/app/src/ui/Timeline.tsx packages/app/src/App.tsx packages/app/test/timeline.test.tsx
git commit -m "app: flip sleep/woke when editing an entry"
```

---

## Out of scope

Nap pairing and durations, sleep insights, type flips on feed/toilet/walk entries, e2e changes (the cross-device spec stays as-is), any i18n.
