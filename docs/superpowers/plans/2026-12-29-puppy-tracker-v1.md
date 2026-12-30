# Theo v1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A self-hosted PWA where two owners log a puppy's feeds, toilet stops, and wake-ups offline-first from their phones, synced through a small homelab API, with a shared timeline and a "pooed today?" badge.

**Architecture:** Offline-first React PWA writing immutable events to IndexedDB and draining them to a Hono API (Postgres on CNPG, pocket-id passkey auth via HttpOnly cookie sessions). Events are append-only with server-assigned `seq` cursors; deletes and time corrections are tombstone + replacement, so there are no update conflicts. Live updates are SSE (server-side 2s poll).

**Tech Stack:** pnpm workspaces, TypeScript, React 19 + Vite + Tailwind 4, vite-plugin-pwa, Dexie 4 + dexie-react-hooks, Hono 4, node-postgres, zod 4, Vitest, Playwright, Docker/k8s (kustomize).

**Spec:** `docs/superpowers/specs/2026-12-29-puppy-tracker-design.md`

## Global Constraints

- UK English in all user-facing copy.
- App display name: **Theo**.
- No third-party services: app + API + Postgres all self-hosted on the homelab cluster; pocket-id is the only external identity provider.
- Event facts are immutable; the **only** mutable field is `tombstoned`, flipped solely by the push endpoint's conflict upsert and **only upward** (`SET tombstoned = events.tombstoned OR EXCLUDED.tombstoned`) — so a retried tombstoned copy flips the row, a retried live copy is a no-op, and nothing ever clears the flag. Deletes and corrections are tombstones/replacements (client UUID ids, append-only).
- Device clock is trusted: `time` comes from the client; the server never adjusts event times.
- Sync never blocks logging: a log must complete against IndexedDB alone.
- Logging: four home-screen buttons — Pee / Poo / Ate / Woke; toilet completes with one place tap from `outside | pad | accident` (pad is NOT an accident).
- "Pooed today?" = any non-tombstoned `toilet` event with `kind: 'poo'` since **local** midnight.
- v1 contains no reminders, no interval medians, no trend charts (step 2 out of scope). Treats are not logged.
- Auth: exactly the two pocket-id subject IDs from `HOUSEHOLD_SUBJECTS`; no signup, no account UI.
- Package manager: pnpm. Node 22. All packages TypeScript strict.

## Review Focus

- **Poo at 00:03 local must count as "today"** (and 23:58 yesterday must not) — badge uses local midnight, not UTC. Pinned: badge boundary test, Task 9.
- **A tombstoned event must never resurface**, even if a stale pull/SSE replay re-delivers its older non-tombstoned copy after the tombstone arrived. Pinned: upsert rule test, Task 6.
- **Server-side tombstone flips are one-way**: the push upsert sets `tombstoned = true` and never clears it; a re-pushed live copy must not resurrect a row. Pinned: Task 4.
- **Retried batch pushes must be idempotent** (same ids → no duplicate rows; a retried live copy is a no-op; a repeated tombstone retry changes nothing further) — the offline client retries on flaky connections. The **first** tombstone flip of a row advances its `seq` (fresh `nextval`) so caught-up cursors see the flip; every later retry of that row leaves `seq` untouched. Pinned: Task 4.
- **The outbox drains in `loggedAt` order** so the timeline story order survives sync. Pinned: Task 7.
- **Out-of-order arrival must not break the timeline**: a partner's phone with clock skew may deliver a future-dated event first; grouping is by event `time`, not arrival. Pinned: Task 9.

---

### Task 1: Workspace scaffold + shared event schema

**Files:**
- Create: `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `.gitignore`
- Create: `packages/shared/package.json`, `packages/shared/tsconfig.json`
- Create: `packages/shared/src/event.ts`, `packages/shared/src/schema.ts`
- Test: `packages/shared/test/schema.test.ts`

**Interfaces:**
- Produces (everything downstream imports these from `@theo/shared`):
```ts
export type EventType = 'feed' | 'toilet' | 'wake'
export type ToiletKind = 'pee' | 'poo'
export type ToiletPlace = 'outside' | 'pad' | 'accident'
export interface ToiletDetails { kind: ToiletKind; place: ToiletPlace }
export interface FeedDetails { amount?: string }
export interface AppEvent {
  id: string; type: EventType; time: string; loggedAt: string;
  tombstoned: boolean; details?: ToiletDetails | FeedDetails
}
export interface WireEvent extends AppEvent { seq: number; author: string; householdId: string }
export const wireEventSchema: z.ZodType<WireEvent>
export const eventBatchSchema: z.ZodType<{ events: AppEvent[] }>   // client → server push
export function makeEvent(type: EventType, details?: ToiletDetails | FeedDetails,
  now?: Date, idFactory?: () => string): AppEvent   // time = loggedAt = now (default new Date())
```

- [ ] **Step 1: Scaffold workspace** — root `package.json` (private, scripts: `"test": "pnpm -r --workspace-concurrency=1 run test"`), `pnpm-workspace.yaml` listing `packages/*`, strict `tsconfig.base.json`, `.gitignore` (`node_modules/`, `dist/`, `*.tsbuildinfo`). Shared package depends on `zod@^4`, `vitest@^3`, `typescript`.
- [ ] **Step 2: Write the failing test** — `packages/shared/test/schema.test.ts`:
```ts
import { describe, it, expect } from 'vitest'
import { wireEventSchema, eventBatchSchema, makeEvent } from '@theo/shared'

const validWire = { id: '7c9e...', type: 'toilet', time: '2026-12-29T07:10:00.000Z',
  loggedAt: '2026-12-29T07:10:05.000Z', tombstoned: false,
  details: { kind: 'poo', place: 'outside' }, seq: 3, author: 'sub-alice', householdId: 'theo' }

it('accepts a valid wire event', () => expect(() => wireEventSchema.parse(validWire)).not.toThrow())
it('rejects an unknown place', () =>
  expect(() => wireEventSchema.parse({ ...validWire, details: { kind: 'poo', place: 'garden' } })).toThrow())
it('rejects feed details on a toilet event', () =>
  expect(() => wireEventSchema.parse({ ...validWire, details: { amount: 'half scoop' } })).toThrow()))
it('rejects a batch without an events array', () =>
  expect(() => eventBatchSchema.parse({})).toThrow())
it('makeEvent stamps time=loggedAt from now and generates an id', () => {
  const e = makeEvent('wake', undefined, new Date('2026-12-29T06:50:00Z'), () => 'fixed-id')
  expect(e).toMatchObject({ id: 'fixed-id', type: 'wake', tombstoned: false,
    time: '2026-12-29T06:50:00.000Z', loggedAt: '2026-12-29T06:50:00.000Z' })
})
```
(`details` is validated by a discriminated union on `type`: `toilet`→`ToiletDetails`, `feed`→`FeedDetails`, `wake`→no details.)
- [ ] **Step 3: Implement** `src/event.ts` (types + `makeEvent` via `crypto.randomUUID` default) and `src/schema.ts` (discriminated zod schemas).
- [ ] **Step 4: Run** `pnpm -C packages/shared test -v` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "workspace scaffold and shared event schema"`.

### Task 2: API skeleton, config, migrations

**Files:**
- Create: `packages/api/package.json`, `packages/api/tsconfig.json`, `packages/api/docker-compose.test.yml`
- Create: `packages/api/src/config.ts`, `packages/api/src/app.ts`, `packages/api/src/index.ts`, `packages/api/src/db.ts`, `packages/api/src/migrate.ts`, `packages/api/src/migrations/001_init.sql`
- Test: `packages/api/test/migrate.test.ts`, `packages/api/test/config.test.ts`, `packages/api/test/healthz.test.ts`

**Interfaces:**
- Produces: `createApp(deps: { db: Pool; config: Config }): Hono` (tests inject a real Pool); `runMigrations(db: Pool): Promise<void>`; `loadConfig(env: NodeJS.ProcessEnv): Config` (throws on missing values).
- `Config` fields: `port, databaseUrl, sessionSecret, householdId ('theo'), householdSubjects: string[], oidcIssuer, oidcClientId, oidcClientSecret, baseUrl, sseTickMs (default 2000), authBypassSubjects: string[]` — bypass subjects are populated only when `AUTH_BYPASS_SUBJECTS` is set **and** `NODE_ENV` is `'test'` or `'development'`; any other `NODE_ENV` (including unset) leaves the bypass empty and the route inert.
- Test DB: `docker compose -f packages/api/docker-compose.test.yml up -d` → postgres:17-alpine on `localhost:54329`, `DATABASE_URL=postgres://postgres:postgres@localhost:54329/postgres`.

- [ ] **Step 1: Write the failing tests**
  - `config.test.ts`: `loadConfig` with all required env returns parsed values (`HOUSEHOLD_SUBJECTS='a,b'` → `['a','b']`); missing `SESSION_SECRET` throws; `AUTH_BYPASS_SUBJECTS` set with `NODE_ENV` unset (or `'production'`) yields an empty `authBypassSubjects`; set with `'test'` yields the list.
  - `healthz.test.ts`: `GET /healthz` returns `200 {ok: true}` with no cookie and without touching the database.
  - `migrate.test.ts`: after `runMigrations` on a fresh database, `events` and `households` tables exist; a second `runMigrations` is a no-op (row count in `schema_migrations` unchanged).
- [ ] **Step 2: Start test DB** `docker compose -f packages/api/docker-compose.test.yml up -d` — Expected: container healthy.
- [ ] **Step 3: Run** `pnpm -C packages/api test` — Expected: FAIL (modules missing).
- [ ] **Step 4: Implement** — `001_init.sql`:
```sql
CREATE TABLE IF NOT EXISTS households (
  id text PRIMARY KEY,
  members text[] NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id uuid PRIMARY KEY,
  household_id text NOT NULL REFERENCES households(id),
  author text NOT NULL,
  type text NOT NULL CHECK (type IN ('feed','toilet','wake')),
  time timestamptz NOT NULL,
  logged_at timestamptz NOT NULL,
  tombstoned boolean NOT NULL DEFAULT false,
  details jsonb,
  seq bigserial UNIQUE NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
```
`migrate.ts` applies `.sql` files in filename order, recording each in `schema_migrations(filename PRIMARY KEY, applied_at)`; `app.ts` = bare `new Hono()` mounting `GET /healthz` → `200 {ok: true}` (no auth, no DB touch — this is the liveness target); `index.ts` = `loadConfig(process.env)` → Pool → `runMigrations` → serve on `config.port` (default 8787).
- [ ] **Step 5: Run** `pnpm -C packages/api test` — Expected: PASS.
- [ ] **Step 6: Commit** `git commit -m "api skeleton with config and migrations"`.

### Task 3: API auth — pocket-id BFF session

**Files:**
- Create: `packages/api/src/auth.ts`, `packages/api/test/auth.test.ts`, `packages/api/test/stub-idp.ts`

**Interfaces:**
- Consumes: `createApp(deps)` from Task 2; deps gain `config`.
- Produces: routes `GET /auth/login` (302 to IdP authorize with `state`), `GET /auth/callback` (exchange code → verify `sub ∈ config.householdSubjects` → set cookie `theo_session`; disallowed sub → 403 no cookie; bad/missing state → 400), `POST /auth/logout` (clears cookie), `GET /api/me` (`{ sub }` or 401), dev-only `GET /auth/bypass?sub=` (sets a session when `authBypassSubjects` includes `sub`), and middleware `requireAuth` on all `/api/*` except `/api/me` (which returns 401 rather than redirecting).
- Session cookie: payload `${sub}.${expEpochMs}` HMAC-SHA256-signed with `sessionSecret`, base64url; attributes `HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000` (30 days).

- [ ] **Step 1: Write the failing tests** (`stub-idp.ts` is a minimal Hono app: `/.well-known/openid-configuration`, `/authorize` → 302 back with `code=code-1&state`, `/token`, `/userinfo` returning configurable `sub`):
```ts
it('401 without a cookie'; request app GET /api/events with no cookie → 401)
it('200 with a valid session cookie for an allowed subject')          // sign payload with config.sessionSecret
it('403 for a valid cookie whose sub is not in householdSubjects')
it('401 for a tampered cookie (bad signature)')
it('login redirects to the IdP authorize URL with state')             // GET /auth/login → 302, location contains stub /authorize
it('callback exchanges code and sets the session cookie', async () => {
  // GET /auth/callback?code=code-1&state=<state captured from login> → 302, Set-Cookie theo_session
  // then GET /api/me with that cookie → { sub: 'alice' }
})
it('callback rejects a subject outside the household with 403 and no cookie')
it('callback with an unknown state returns 400')
it('bypass route sets a session only for listed subjects when enabled')
```
- [ ] **Step 2: Run** `pnpm -C packages/api test` — Expected: new tests FAIL.
- [ ] **Step 3: Implement** `auth.ts`: state kept in an in-module `Map<state, issuedAt>` (single-instance API; entries expire after 10 min); discovery fetch of `{ authorization_endpoint, token_endpoint, userinfo_endpoint }` cached at first login; userinfo `sub` is the identity.
- [ ] **Step 4: Run** `pnpm -C packages/api test` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "pocket-id BFF auth with signed session cookie"`.

### Task 4: API events — idempotent batch push

**Files:**
- Create: `packages/api/src/events.ts`
- Test: `packages/api/test/events-push.test.ts`

**Interfaces:**
- Consumes: `@theo/shared` `eventBatchSchema`; `requireAuth` from Task 3.
- Produces: `POST /api/events/batch` body `{ events: AppEvent[] }` → `200 { saved: { id: string; seq: number }[] }`. Insert is by `INSERT ... ON CONFLICT (id) DO UPDATE SET tombstoned = events.tombstoned OR EXCLUDED.tombstoned, seq = CASE WHEN EXCLUDED.tombstoned AND NOT events.tombstoned THEN nextval('events_seq_seq') ELSE events.seq END`, then `SELECT id, seq FROM events WHERE id = ANY($1)` — so a retried batch never duplicates rows; a tombstoned copy of a known id flips the stored row one-way **and advances its `seq` exactly once** (the flip becomes visible to caught-up seq-cursors, so partner devices learn of the delete); a later live copy or repeated tombstone retry of the same id is a full no-op (no un-tombstone, no seq churn); a retried **live** copy is a no-op on the stored row (`tombstoned` is the only fact field the upsert ever touches). `author` = cookie subject; `householdId` = `config.householdId`. Invalid body → 400 (zod message), malformed JSON included. First run also ensures the `households` row exists (`INSERT INTO households (id, members) VALUES ($1, $2) ON CONFLICT DO NOTHING` with `config.householdSubjects`).

- [ ] **Step 1: Write the failing tests** (authed via a cookie signed in-test):
```ts
it('saves a batch and returns per-event seqs')                 // 2 events → saved has both ids, seqs distinct and increasing
it('is idempotent: re-posting the same batch returns the same seqs and adds no rows')
it('pushing a tombstoned copy of a known id flips the stored row to tombstoned, one-way')  // re-posting the live copy afterwards leaves it tombstoned
it('rejects an invalid event with 400', )                      // place: 'garden'
it('requires auth')                                            // no cookie → 401
it('stamps author from the session subject')
```
- [ ] **Step 2: Run** `pnpm -C packages/api test` — Expected: FAIL.
- [ ] **Step 3: Implement** `events.ts` mounting the route with the zod parse + the tombstoned-only conflict upsert + reselect.
- [ ] **Step 4: Run** `pnpm -C packages/api test` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "idempotent batch event push"`.

### Task 5: API events — pull-since and SSE stream

**Files:**
- Modify: `packages/api/src/events.ts`
- Test: `packages/api/test/events-pull.test.ts`

**Interfaces:**
- Produces: `GET /api/events?since=<seq>` → `200 { events: WireEvent[]; cursor: number }` — rows with `seq > since`, ordered by `seq`, **including tombstoned rows**; `cursor` = max seq returned (or `since` when empty). `GET /api/events/stream?since=<seq>` → SSE: the effective cursor comes from the `Last-Event-ID` header when present, otherwise the `since` query param; every `config.sseTickMs`, emit `data: {"events":[...],"cursor":N}` for rows beyond the listener's cursor when any exist, else emit a `: ping` comment line (keeps idle connections warm through the Cloudflare tunnel; per-connection cursor advances with each message).

- [ ] **Step 1: Write the failing tests**
```ts
it('returns only rows with seq > since, ordered by seq')       // push 3 → GET since=1 → 2 events
it('includes tombstoned events in pulls')                      // tombstone one → still returned, tombstoned: true
it('empty range returns cursor == since and no events')
it('honours the Last-Event-ID header over the query param')    // header 2, query since=0 → first message carries only seq > 2
it('emits a ping comment on idle ticks')                       // no new rows → stream produces a ': ping' frame
it('SSE delivers new events within one tick', async () => {    // app built with sseTickMs: 50
  // open GET /api/events/stream?since=0 reading the body stream;
  // after headers, push a new event; expect a chunk containing it within 1000 ms
})
```
- [ ] **Step 2: Run** — Expected: new tests FAIL.
- [ ] **Step 3: Implement** — pull is one SELECT; SSE is a `streamSSE` handler with a `setInterval(config.sseTickMs)` query loop (cleared on connection close): new rows emit a data frame, idle ticks emit `: ping`; the effective cursor is `Last-Event-ID` header first, query param second. Polling is deliberate; NOTIFY/LISTEN is a step-2 optimisation.
- [ ] **Step 4: Run** `pnpm -C packages/api test` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "pull-since and SSE event stream"`.

### Task 6: App — Dexie event repository

**Files:**
- Create: `packages/app/package.json`, `packages/app/tsconfig.json`, `packages/app/vite.config.ts` (minimal for now), `packages/app/src/db.ts`
- Test: `packages/app/test/db.test.ts`

**Interfaces:**
- Consumes: `@theo/shared` types; deps `dexie@^4`, `dexie-react-hooks`, `fake-indexeddb` (dev), `vitest`.
- Produces:
```ts
export const db: Dexie                       // table 'events', keyPath 'id',
                                             // index string: 'id, seq, syncState, loggedAt, time'
                                             // (no boolean columns — IndexedDB cannot index them; tombstones are filtered in JS,
                                             //  step 2 may add a numeric mirror column if a query ever needs one)
export type StoredEvent = AppEvent & { seq?: number; author?: string }   // pending local rows have no seq/author yet
export function addPendingEvent(e: AppEvent): Promise<void>        // syncState: 'pending'
export function markSynced(ids: string[], seqs: Record<string, number>): Promise<void>
export function upsertPulled(events: WireEvent[]): Promise<number> // returns new cursor (max seq seen)
export function getCursor(): Promise<number>                       // meta row or 0
export function pendingEvents(): Promise<AppEvent[]>               // ordered by loggedAt ascending
export function allEvents(): Promise<StoredEvent[]>                // everything, tombstones included
```
- **Upsert rule (the Review Focus pin):** an incoming event overwrites a stored copy only if the incoming `seq` is newer **or** the incoming copy is `tombstoned: true`; a stored tombstone can never be un-tombstoned.

- [ ] **Step 1: Write the failing tests** (`fake-indexeddb/auto` imported in the test setup):
```ts
it('addPendingEvent stores an event with syncState pending')
it('markSynced stores per-event seqs and flips syncState to synced')
it('pendingEvents orders by loggedAt ascending')               // insert wake 06:50 then pee 07:10
it('upsertPulled inserts unseen events and returns the max seq as cursor')
it('a pulled tombstone wins over an older synced copy')        // store seq 2 alive; pull seq 3 tombstoned same id → stored tombstoned
it('a pulled older copy never un-tombstones a stored tombstone') // store tombstoned seq 5; pull same id alive seq 2 → stays tombstoned
it('getCursor starts at 0 and follows upserts')
```
- [ ] **Step 2: Run** `pnpm -C packages/app test` — Expected: FAIL.
- [ ] **Step 3: Implement** `db.ts` per the rule above; cursor stored as a meta row (`{ keyPath: 'key' }` table `meta`) under `'cursor'`.
- [ ] **Step 4: Run** `pnpm -C packages/app test` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "dexie event repository with tombstone-safe upsert"`.

### Task 7: App — sync engine

**Files:**
- Create: `packages/app/src/sync.ts`, `packages/app/src/api.ts`
- Test: `packages/app/test/sync.test.ts`

**Interfaces:**
- Consumes: Task 6 repository functions; `@theo/shared`.
- Produces (`api.ts`): `postBatch(events: AppEvent[]): Promise<{ saved: { id: string; seq: number }[] }>`, `pullSince(seq: number): Promise<{ events: WireEvent[]; cursor: number }>`, `openStream(since: number, onEvents: (es: WireEvent[]) => void): () => void` (EventSource; returns close). All fetch same-origin `/api/...`; on 401 they `window.location.assign('/auth/login')`.
- Produces (`sync.ts`): `export async function sync(): Promise<{ pushed: number; pulled: number }>` — push `pendingEvents()` in order via `postBatch`, then `markSynced`, then `pullSince(getCursor())` → `upsertPulled`; and `startLiveUpdates(): () => void` — **calls `sync()` once immediately**, then on `online` and on `visibilitychange` (when visible), and opens the SSE stream from the current cursor. `sync()` and `onEvents` only ever write to Dexie — the UI observes the database through `useLiveQuery` (Task 9); no React state is threaded through the sync engine.

- [ ] **Step 1: Write the failing tests** (mock `fetch` via msw; fake-indexeddb):
```ts
it('pushes pending events in loggedAt order', async () => {    // wake 06:50, pee 07:10
  // assert request body events[0].id === wake.id
})
it('marks pushed events synced with their server seqs')
it('pulls since the cursor and upserts results')               // msw returns a tombstone → stored tombstoned, cursor advanced
it('a push failure leaves events pending')                     // msw 500s the batch → pendingEvents still has both
it('startLiveUpdates syncs once immediately on start')         // expect the pull endpoint fetched on start
it('startLiveUpdates re-syncs on visibilitychange', async () => {
  // dispatch visibilitychange → expect the pull endpoint was fetched again
})
```
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `pnpm -C packages/app test` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "offline-first sync engine with ordered outbox"`.

### Task 8: App — logging UI (four buttons + place picker + ate sheet)

**Files:**
- Create: `packages/app/src/main.tsx`, `packages/app/src/App.tsx`, `packages/app/src/ui/LogButtons.tsx`, `packages/app/src/ui/PlacePicker.tsx`, `packages/app/src/ui/AteSheet.tsx`, `packages/app/src/index.css` (Tailwind v4 `@import "tailwindcss"`)
- Modify: `packages/app/vite.config.ts` (react + tailwind plugins)
- Test: `packages/app/test/log-buttons.test.tsx` (+ `vitest` jsdom environment, `@testing-library/react`, `@testing-library/user-event`)

**Interfaces:**
- Consumes: `makeEvent`, `addPendingEvent` (Tasks 1, 6); then `sync()` is fire-and-forget after each log (`void sync()` — never awaited by the UI).
- Produces: `<LogButtons onLogged={() => void} />` rendering four buttons labelled exactly **Pee**, **Poo**, **Ate**, **Woke**; Pee/Poo open `<PlacePicker kind={kind} onPick={(place) => …} />` with three buttons labelled **Outside**, **Pad**, **Accident** (Outside styled as the encouraged default: `bg-green-600 text-white`, others muted); **Ate** opens `<AteSheet onSave={(amount?: string) => …} />` (optional free-text amount, Save button). Every completion writes one pending `AppEvent` (toilet events carry `ToiletDetails`; feed carries `amount` when given).

- [ ] **Step 1: Write the failing tests**
```ts
it('renders the four buttons with exact labels')
it('pee → Outside writes a pending toilet event with place outside')   // user-event clicks; read db via allEvents()
it('poo → Pad writes kind poo, place pad')
it('ate → save with empty amount writes a feed event without details.amount')
it('wake writes a wake event immediately (no sheet)')
```
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the components; `App.tsx` mounts `<LogButtons>` alone for now (timeline arrives in Task 9). A fixed `key` order on the sheets is irrelevant; the only pinned copy is the seven labels above.
- [ ] **Step 4: Run** `pnpm -C packages/app test` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "logging UI: four buttons, place picker, ate sheet"`.

### Task 9: App — pooed-today badge, timeline, correction sheet

**Files:**
- Create: `packages/app/src/insights.ts`, `packages/app/src/ui/Timeline.tsx`, `packages/app/src/ui/EntrySheet.tsx`
- Modify: `packages/app/src/App.tsx` (badge + timeline below the buttons; `startLiveUpdates()` on mount)
- Test: `packages/app/test/insights.test.ts`, `packages/app/test/timeline.test.tsx`

**Interfaces:**
- Consumes: Task 6 `allEvents(): Promise<StoredEvent[]>`, Task 7 `sync`/`startLiveUpdates`; the timeline and badge render from Dexie via `useLiveQuery` (`dexie-react-hooks`), so rows written by pull or SSE appear without any refresh wiring.
- Produces:
```ts
export function pooedToday(events: StoredEvent[], now: Date): boolean
export function groupEventsByDay(events: StoredEvent[], now: Date): { label: string; events: StoredEvent[] }[]
// labels: 'Today', 'Yesterday', else UK format 'Mon 29 Dec'; tombstoned excluded; sorted by time desc within group
```
`<Timeline onOpen={(e: StoredEvent) => void} />` renders the groups; rows show `HH:MM`, an icon per type, and place colour (`outside` green, `pad` amber, `accident` red). `<EntrySheet event onCorrect={(newTime: string) => void} onDelete={() => void} />`.
Correction and delete (owned by App handlers, exported as `replaceEventTime(id, newTime: Date)` and `deleteEvent(id)` in `src/events-ui.ts` for tests) tombstone the original by marking the stored row `tombstoned: true` **and `syncState: 'pending'`** — so it drains through the outbox and the push upsert flips the server copy — **and** for a correction additionally write a pending replacement (same `type`/`details`, new id, `time` = corrected, `loggedAt` = now); delete writes the tombstone only.

- [ ] **Step 1: Write the failing tests** — construct dates with local `new Date(2026, 11, 29, h, m)` so the test is timezone-independent:
```ts
// insights.test.ts
it('poo at 00:03 today counts; poo at 23:58 yesterday does not')   // now = today 08:00
it('a tombstoned poo does not count')
it('only poo counts — pee today alone is false')
// timeline.test.tsx
it('groups into Today/Yesterday by event time, sorted desc within day')  // wake 06:50, pee 07:10 today; poo accident 21:00 yesterday
it('excludes tombstoned events')
it('handles a future-dated event without breaking grouping')      // event at now + 90 minutes lands in Today (clock skew pin)
it('correction tombstones the original (pending again, so it drains in the outbox) and writes a pending replacement with the new time and same details')
it('delete marks the original tombstoned and pending, with no replacement')
it('timeline re-renders when a pulled event is upserted')          // useLiveQuery render; upsertPulled outside React → entry appears
```
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** `insights.ts` (pure), `Timeline.tsx`, `EntrySheet.tsx` (datetime-local input for correction; Delete button), handlers in `events-ui.ts`; wire into `App.tsx`.
- [ ] **Step 4: Run** `pnpm -C packages/app test` — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "pooed-today badge, day-grouped timeline, time correction"`.

### Task 10: App — PWA shell (manifest, icons, install hints)

**Files:**
- Modify: `packages/app/vite.config.ts` (VitePWA plugin), `packages/app/index.html` (create if not present: `<title>Theo</title>`, viewport, theme-color)
- Create: `packages/app/public/icon.svg`, `packages/app/src/ui/InstallHint.tsx`
- Test: `packages/app/test/install-hint.test.tsx`

**Interfaces:**
- Manifest: `name: 'Theo'`, `short_name: 'Theo'`, `display: 'standalone'`, `start_url: '/'`, `theme_color: '#16a34a'`, `background_color: '#ffffff'`, icons 192/512 generated from `icon.svg`. Service worker: `registerType: 'autoUpdate'`.
- `<InstallHint />`: if `beforeinstallprompt` fires → button **Install Theo** calling `prompt()`; if the UA is iOS (no event, Safari) → static line "Add Theo to your Home Screen: Share → Add to Home Screen"; else render nothing.

- [ ] **Step 1: Write the failing test** — render `<InstallHint />` with a stubbed `beforeinstallprompt` event → the Install button appears and calls `prompt()`; with an iOS UA string → the Add to Home Screen copy renders.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** — `icon.svg` is a fixed paw print (four toe ellipses + pad circle, `fill="#16a34a"` on white); generate PNGs once with `pnpm dlx @vite-pwa/assets-generator --preset minimal-2023 packages/app/public/icon.svg` and reference via the plugin's `pwaAssets` integration; commit the generated PNGs.
- [ ] **Step 4: Run** `pnpm -C packages/app test && pnpm -C packages/app build` — Expected: PASS; build emits the manifest + service worker in `dist/`.
- [ ] **Step 5: Commit** `git commit -m "PWA shell: manifest, icons, install hints"`.

### Task 11: E2E — log on one device, appears on the other

**Files:**
- Create: `packages/app/e2e/cross-device.spec.ts`, `packages/app/e2e/global-setup.ts`, `packages/app/playwright.config.ts`
- Modify: `packages/api/src/auth.ts` if the bypass route needs a list-based variant (it already takes `authBypassSubjects`)

**Interfaces:**
- Consumes: Task 3 bypass route; Tasks 4–5 endpoints; Task 10 built app.
- Playwright config: a `globalSetup` that runs `docker compose -f packages/api/docker-compose.test.yml up -d --wait` so the test database exists before anything connects; two `webServer`s — `vite preview` (port 4173, `preview.proxy` sends `/api` and `/auth` to `localhost:8787`) and the API (`tsx src/index.ts`, env: `DATABASE_URL` → the Task 2 test DB, `NODE_ENV='test'`, `AUTH_BYPASS_SUBJECTS='alice,bob'`, `SESSION_SECRET='test-secret'`, `HOUSEHOLD_SUBJECTS='alice,bob'`, `OIDC_*` dummies, `SSE_TICK_MS=200`).

- [ ] **Step 1: Write the failing test**
```ts
// context A: visit /, bypass as alice; click Poo → click Outside.
// context B (separate browser context): visit /, bypass as bob.
//   expect the timeline to show a poo entry (place colour green class) within 5s (SSE or sync-on-visibility).
// context B: click Pee → Outside; context A: page.reload(); expect a pee entry within 5s.
```
- [ ] **Step 2: Run** `pnpm -C packages/app test:e2e` — Expected: FAIL or pass trivially-early — verify it fails when the API is stopped once, then re-run with the API up.
- [ ] **Step 3: Fix forward** until green; no production code changes expected beyond what earlier tasks missed.
- [ ] **Step 4: Commit** `git commit -m "cross-device e2e: log on one phone, visible on the other"`.

### Task 12: Containers + Flux deploy manifests (house app-template pattern)

**Files:**
- Create: `packages/api/Dockerfile`, `packages/app/Dockerfile`, `packages/app/nginx.conf`
- Create: `deploy/kustomization.yaml`, `deploy/helmrelease.yaml`, `deploy/externalsecret.yaml`, `deploy/ks.yaml` (reference copy for the gitops repo)

**Interfaces:**
- Consumes: the house GitOps pattern — template: `/home/russell/repos/k8s-gitops/kubernetes/apps/home/home-assistant/app/` (bjw-s `app-template` HelmRelease + ExternalSecret + `postgres-init` initContainer). Copy shapes, change names: app `theo`, namespace `home`, database `theo` on the shared CNPG cluster `postgres` (service `postgres-rw.database.svc.cluster.local`).
- `helmrelease.yaml`: `chartRef` = OCIRepository `app-template` (`flux-system`); controllers `api` (image `ghcr.io/rust84/theo-api`, port 8787, `envFrom: theo-secret`, `NODE_ENV=production` pinned so the dev-only bypass route cannot arm even if `AUTH_BYPASS_SUBJECTS` ever leaks into the env; liveness + readiness on `/healthz` — Kubernetes probes treat any non-2xx/3xx status, including 401, as a failure) and `web` (image `ghcr.io/rust84/theo-web`, port 80, liveness `/`); `initContainers.init-db` = `ghcr.io/home-operations/postgres-init:17` with `envFrom: theo-secret`; image tags initially `main`, owner pins digests per house convention after first publish. `route`: hostname `theo.${SECRET_DOMAIN}`, parentRef `envoy-external` (namespace `network` — the Cloudflare-tunnel path); rules: path prefixes `/api` and `/auth` → the api service, fallback rule → web.
- `externalsecret.yaml`: ExternalSecret (`ClusterSecretStore: onepassword`, `creationPolicy: Owner`) targeting `theo-secret`; template keys: app env (`DATABASE_URL: 'postgresql://{{ .POSTGRES_USER }}:{{ .POSTGRES_PASS }}@postgres-rw.database.svc.cluster.local/theo'`, `SESSION_SECRET`, `HOUSEHOLD_SUBJECTS`, `HOUSEHOLD_ID: theo`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `BASE_URL`) and postgres-init keys (`INIT_POSTGRES_DBNAME: theo`, `INIT_POSTGRES_HOST: postgres-rw.database.svc.cluster.local`, `INIT_POSTGRES_USER`, `INIT_POSTGRES_PASS`, `INIT_POSTGRES_SUPER_PASS`); `dataFrom` extracts the `theo` and `cloudnative-pg-superuser` 1Password items (owner creates the `theo` item once, as with other apps).
- `web.yaml` (nginx) is folded into the `web` controller; `nginx.conf`: SPA fallback (`try_files $uri /index.html`), `index.html` → `no-cache`, `/assets/` → `immutable, max-age=30d`.
- `ks.yaml` is a reference Flux Kustomization; wiring it into `k8s-gitops/kubernetes/apps/` and applying to the cluster stays the owner's change in that repo, per GitOps.

- [ ] **Step 1: Write Dockerfiles** (multi-stage: pnpm build → runtime images; api runs `node dist/index.js`; web copies `dist/` + `nginx.conf` into nginx:alpine).
- [ ] **Step 2: Verify the web image serves the SPA**
```bash
docker build -t theo-web -f packages/app/Dockerfile . 
docker run -d -p 8080:80 theo-web && curl -s localhost:8080/ | grep -o '<title>Theo</title>' && curl -s -o /dev/null -w '%{http_code}' localhost:8080/timeline
```
Expected: title found; second curl `200` (SPA fallback). Then stop the container.
- [ ] **Step 3: Write the Flux manifests** copying the template shapes for app `theo`, namespace `home`, database `theo` on cluster `postgres`.
- [ ] **Step 4: Verify** — extract the values (`yq '.spec.values' deploy/helmrelease.yaml > /tmp/theo-values.yaml`) and render `helm template theo oci://ghcr.io/bjw-s-labs/helm/app-template -f /tmp/theo-values.yaml` (chart version from the `app-template` OCIRepository in k8s-gitops if reachable, else latest). Expected: renders the `api` and `web` Deployments with the `init-db` initContainer and an HTTPRoute carrying the `/api`, `/auth` path rules — without error.
- [ ] **Step 5: Commit** `git commit -m "containers and k8s deploy manifests"`.

### Task 13: CI — build and publish images

**Files:**
- Create: `.github/workflows/build.yml`

**Interfaces:**
- Produces: on push to `main` and on tags `v*`, a workflow that runs `pnpm -r test`, then builds/pushes `ghcr.io/rust84/theo-api` and `ghcr.io/rust84/theo-web` (docker/build-push-action, `GITHUB_TOKEN` registry auth). Cluster pulls from ghcr.io follow the house convention (owner confirms the pull secret).

- [ ] **Step 1: Write the workflow** (test job → two build jobs, paths per package so unchanged packages skip rebuild).
- [ ] **Step 2: Verify** `pnpm -r test` locally — Expected: PASS (the workflow's same command).
- [ ] **Step 3: Commit** `git commit -m "ci: test and publish api/web images"`.

---

## Out of scope (step 2, next plan)

Interval medians (meal→toilet, wake→toilet), outside-share trend, accidents/day trend, LISTEN/NOTIFY for SSE, "since last wake" badge refinement.
