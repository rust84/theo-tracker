# Entry edit and audit design

Date: 2027-01-01  
Status: proposed

## Intent

When editing a timeline entry, the correction form should appear directly below that entry. Each entry should also have a simple audit line showing who created it and who last modified it, and when. Modification history is not needed.

## Goals and non-goals

- Goals: inline editor below the selected row; per-entry audit line for creator and latest modifier; preserve the append-only event model.
- Non-goals: separate audit screen, full modification history, backfill for existing entries, audit display for deleted rows, and a new audit table.

## Constraints

- Corrections remain tombstone + replacement events.
- `author` is stamped by the API from the session on push, so audit details can be incomplete until sync.
- Existing events have no correction link and will not be backfilled.

## Approaches

1. **Link corrections (picked):** add optional `replacesId` to replacement events. Follow the chain to the oldest event for the creator; use the current event's `author` and `loggedAt` for the latest modifier. No new table, but audit details appear after sync and old entries without a link are treated as unmodified.
2. **Event audit fields:** explicit creator/modifier fields are more reliable offline but require broader schema and API changes.
3. **Separate audit table:** clean separation, but adds a table, endpoint, and sync path.

Link corrections is the smallest change that fits the requested simple audit line.

## Design

- Shared: add optional `replacesId` to `AppEvent` and the zod event fields; `replaceEventTime` sets it to the original event id.
- API: add a nullable `replaces_id` migration column; include it on insert and wire serialization; leave it unchanged on conflict upsert.
- App sync: preserve `replacesId` through tombstones and wire conversion while continuing to strip server-only fields from outgoing events.
- UI: `App` keeps selected state; `Timeline` renders `EntrySheet` inside the selected row directly below the entry button; remove the bottom-level `EntrySheet`. LogButtons remain hidden while editing (my call).
- Audit line: render inside the inline editor below the entry (my call), showing creator and latest modifier only. Follow `replacesId` to the oldest event for the creator; omit missing data rather than guessing.
- Tests: cover optional `replacesId`, correction linking and tombstone preservation, API persistence/serialization, and the inline editor/audit line in Timeline tests.
