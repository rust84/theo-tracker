# Entry Edit and Audit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the correction form directly below the selected timeline entry and add a per-entry audit line for creator and latest modifier.

**Architecture:** Add optional `replacesId` to correction replacement events, persist it through the API, and preserve it through local tombstones and sync. Derive the audit line by following that link chain; no new audit table or modification history.

**Tech Stack:** React 19 + Vite + Tailwind, Dexie/IndexedDB, Hono + Postgres, zod, Vitest.

**Spec:** `docs/superpowers/specs/2027-01-01-entry-edit-audit-design.md`

## Global Constraints

- Corrections remain tombstone + replacement events; events remain append-only.
- `author` is stamped by the API from the session on push; pending events may lack `author` until sync.
- Existing events are not backfilled; entries without `replacesId` are treated as unmodified.
- No separate audit screen and no modification history.
- LogButtons remain hidden while editing.

## Review Focus

- A correction link is lost when a row is tombstoned or converted for the wire; Task 3 pins this.
- The API conflict upsert overwrites `replaces_id`; Task 2 pins that it stays unchanged.
- The audit chain follows multiple corrections to the oldest event; Task 5 pins this.
- Missing `author` or a missing original event omits that audit part instead of guessing; Task 5 pins this.
- The edit form appears after the whole timeline instead of below the selected row; Task 4 pins this.

---

### Task 1: Shared correction link schema

**Files:**
- Modify: `packages/shared/src/event.ts`
- Modify: `packages/shared/src/schema.ts`
- Test: `packages/shared/test/schema.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `AppEvent.replacesId?: string` and zod acceptance of optional UUID `replacesId`.

- [ ] **Step 1: Write the failing test**

Add a schema test asserting a valid UUID `replacesId` appears in parsed output and a non-UUID `replacesId` throws.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm -C packages/shared exec vitest run test/schema.test.ts`
Expected: FAIL because parsed output lacks `replacesId`.

- [ ] **Step 3: Implement the optional field**

Add `replacesId?: string` to `AppEvent` and `replacesId: z.uuid().optional()` to `eventFields`.

- [ ] **Step 4: Run test to verify it passes**

Run: `pnpm -C packages/shared exec vitest run test/schema.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/shared/src/event.ts packages/shared/src/schema.ts packages/shared/test/schema.test.ts
git commit -m "add optional correction link to shared events"
```

### Task 2: API persistence for correction links

**Files:**
- Create: `packages/api/src/migrations/003_add_replaces_id.sql`
- Modify: `packages/api/src/events.ts`
- Test: `packages/api/test/migrate.test.ts`
- Test: `packages/api/test/events-push.test.ts`
- Test: `packages/api/test/events-pull.test.ts`

**Interfaces:**
- Consumes: `AppEvent.replacesId?: string` from Task 1.
- Produces: nullable Postgres `events.replaces_id` and `WireEvent.replacesId?: string`.

- [ ] **Step 1: Write the failing migration test**

Assert `replaces_id` exists on `events` and is nullable.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm -C packages/api exec vitest run test/migrate.test.ts`
Expected: FAIL because the column is absent.

- [ ] **Step 3: Create the migration**

`003_add_replaces_id.sql`: `ALTER TABLE events ADD COLUMN replaces_id uuid;`

- [ ] **Step 4: Run migration test to verify it passes**

Run: `pnpm -C packages/api exec vitest run test/migrate.test.ts`
Expected: PASS.

- [ ] **Step 5: Write failing push/pull tests**

Assert a pushed event with `replacesId` stores `replaces_id`, a tombstone retry leaves it unchanged, and a pull returns `replacesId`.

- [ ] **Step 6: Run tests to verify they fail**

Run: `pnpm -C packages/api exec vitest run test/events-push.test.ts test/events-pull.test.ts`
Expected: FAIL because the route does not persist or return the field.

- [ ] **Step 7: Implement route support**

Insert/select `replaces_id` and map it to `replacesId`; leave the conflict upsert unchanged.

- [ ] **Step 8: Run tests to verify they pass**

Run: `pnpm -C packages/api exec vitest run test/events-push.test.ts test/events-pull.test.ts`
Expected: PASS.

- [ ] **Step 9: Commit**

```bash
git add packages/api/src/migrations/003_add_replaces_id.sql packages/api/src/events.ts packages/api/test/migrate.test.ts packages/api/test/events-push.test.ts packages/api/test/events-pull.test.ts
git commit -m "persist correction links in the API"
```

### Task 3: App correction link and sync preservation

**Files:**
- Modify: `packages/app/src/events-ui.ts`
- Modify: `packages/app/src/sync.ts`
- Test: `packages/app/test/timeline.test.tsx`
- Test: `packages/app/test/sync.test.ts`

**Interfaces:**
- Consumes: `AppEvent.replacesId?: string` from Task 1.
- Produces: `replaceEventTime(id, newTime)` writes a replacement with `replacesId = id`; tombstones and wire conversion preserve `replacesId`.

- [ ] **Step 1: Write the failing correction tests**

Assert a correction sets `replacement.replacesId` to the original id, and correcting an already-linked event preserves the old link on its tombstone.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm -C packages/app exec vitest run test/timeline.test.tsx`
Expected: FAIL because `replacesId` is absent.

- [ ] **Step 3: Implement correction linking**

Set `replacesId: stored.id` on the replacement and copy `stored.replacesId` into the tombstone when present.

- [ ] **Step 4: Write the failing sync test**

Assert a pending replacement pushes `replacesId`, and a concurrent `replacesId` change prevents `markSynced` from marking the changed row synced.

- [ ] **Step 5: Run sync test to verify it fails**

Run: `pnpm -C packages/app exec vitest run test/sync.test.ts`
Expected: FAIL because `toAppEvent`/`eventContent` omit `replacesId`.

- [ ] **Step 6: Implement sync preservation**

Include `replacesId` in `toAppEvent` and `eventContent`; continue stripping server-only fields.

- [ ] **Step 7: Run tests to verify they pass**

Run: `pnpm -C packages/app exec vitest run test/timeline.test.tsx test/sync.test.ts`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add packages/app/src/events-ui.ts packages/app/src/sync.ts packages/app/test/timeline.test.tsx packages/app/test/sync.test.ts
git commit -m "preserve correction links through app sync"
```

### Task 4: Inline editor placement

**Files:**
- Modify: `packages/app/src/App.tsx`
- Modify: `packages/app/src/ui/Timeline.tsx`
- Test: `packages/app/test/timeline.test.tsx`
- Test: `packages/app/test/app.test.tsx`

**Interfaces:**
- Consumes: existing `EntrySheet` props and App correction/delete callbacks.
- Produces: `TimelineProps.editor?: { eventId: string; onCorrect: (newTime: string) => void; onDelete: () => void; onCancel: () => void }`.

- [ ] **Step 1: Write the failing placement test**

Render `Timeline` with `editor` for an event and assert `Correct entry` is inside the same `<li>` as that event's button, after the button.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm -C packages/app exec vitest run test/timeline.test.tsx`
Expected: FAIL because `Timeline` has no `editor` prop.

- [ ] **Step 3: Implement inline editing**

Render `EntrySheet` inside the selected `<li>` after the entry button; App passes `editor` while selected and removes the bottom-level `EntrySheet`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `pnpm -C packages/app exec vitest run test/timeline.test.tsx test/app.test.tsx`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/app/src/App.tsx packages/app/src/ui/Timeline.tsx packages/app/test/timeline.test.tsx packages/app/test/app.test.tsx
git commit -m "show correction form below the selected entry"
```

### Task 5: Per-entry audit line

**Files:**
- Create: `packages/app/src/audit.ts`
- Create: `packages/app/test/audit.test.ts`
- Modify: `packages/app/src/ui/EntrySheet.tsx`
- Modify: `packages/app/src/ui/Timeline.tsx`
- Test: `packages/app/test/timeline.test.tsx`

**Interfaces:**
- Consumes: `StoredEvent` with optional `author` and `replacesId`.
- Produces: `entryAudit(events, event): EntryAudit` and optional `EntrySheet` prop `audit?: EntryAudit`.

```ts
export interface AuditActor { author: string; loggedAt: string }
export interface EntryAudit { creator?: AuditActor; modifier?: AuditActor }
export function entryAudit(events: StoredEvent[], event: StoredEvent): EntryAudit
```

- [ ] **Step 1: Write the failing audit tests**

Cover unmodified event creator, an event without `replacesId` treated as unmodified, multi-correction chain to oldest creator, missing `author`/original event omission, and a cycle/missing link without an infinite loop.

- [ ] **Step 2: Run test to verify it fails**

Run: `pnpm -C packages/app exec vitest run test/audit.test.ts`
Expected: FAIL because `audit.ts` does not exist.

- [ ] **Step 3: Implement `entryAudit`**

Build an id map, follow `replacesId` with a visited set, and return actor objects only when `author` is present.

- [ ] **Step 4: Write the failing timeline test**

Assert the selected entry's inline editor shows creator/latest modifier when audit data exists and shows no audit line when it does not.

- [ ] **Step 5: Run timeline test to verify it fails**

Run: `pnpm -C packages/app exec vitest run test/timeline.test.tsx`
Expected: FAIL because no audit line is rendered.

- [ ] **Step 6: Implement audit display**

Add optional `audit` to `EntrySheet` and render a small creator/latest-modifier line; Timeline computes `entryAudit(events, event)` and passes it while editing.

- [ ] **Step 7: Run tests to verify they pass**

Run: `pnpm -C packages/app exec vitest run test/audit.test.ts test/timeline.test.tsx`
Expected: PASS.

- [ ] **Step 8: Commit**

```bash
git add packages/app/src/audit.ts packages/app/test/audit.test.ts packages/app/src/ui/EntrySheet.tsx packages/app/src/ui/Timeline.tsx packages/app/test/timeline.test.tsx
git commit -m "show per-entry creator and modifier audit"
```
