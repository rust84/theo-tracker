# Theo — Puppy House-Training Tracker (PWA) — Design

Date: 2026-12-29
Status: owner-check answers incorporated — awaiting final approval
Owner/builder: Russell (solo builder, evenings)

## Intent and why

A two-owner mobile web app for house-training **Theo** the puppy (name
confirmed). Russell (Android) and his partner
(iPhone) each log the puppy's feeds, toilet stops, and wake-ups from their own
phone. The app reveals his rhythms — how long after eating or waking he
typically toilets — answers "has he pooed yet today?" at a glance, and tracks
progress toward toileting outside rather than on the indoor pad.

Why now: house-training is happening now; the value is in capturing real data
during the peak weeks, so speed-to-first-use beats polish.

## Goals

- Log a feed, toilet stop, or wake-up in ≤5 seconds, one-handed, **offline
  included** (the garden has no signal).
- Both owners always see the same timeline; entries sync within moments of
  connectivity.
- Insights that answer real house-training questions:
  - typical interval meal → toilet (per pee/poo)
  - typical interval wake → toilet
  - "pooed today?" yes/no, visible without scrolling
  - progress trend: share of toilet stops happening **outside** rising over
    time; accidents/day falling
- Installs to home screen on Android and iOS (Add to Home Screen).
- No third-party services: everything runs on Russell's homelab Kubernetes
  cluster, exposed via the existing Cloudflare tunnel and real domain.

## Non-goals (v1)

- Reminders, notifications, or alarms of any kind.
- Multi-pet / multi-household product surface (beyond the two-identity
  allowlist in the auth section).
- Health/weight tracking, food-brand logging, photo diary.
- App-store distribution; native wrapper deferred (see upgrade path).
- Training treats and titbits are not logged — "Ate" means proper meals only.
  Accepted gap in the meal→toilet insight (owner decision).

## Anti-goals (a failure even if it "works")

- Logging that takes more than a few seconds or needs a signal — missed logs
  mean the data dies and the app dies with it.
- The partners' phones disagreeing (stale "not pooed yet" causing a double
  feed or a missed let-out).
- Dashboards so heavy that the one-glance answers get buried.

## Constraints

- Mixed phones: Android + iPhone; no Apple Developer fee in v1, which rules
  out TestFlight/native on the iPhone entirely.
- PWA on iOS compromises: install via Safari share sheet (no install prompt),
  no reliable background sync, weak/no push notifications (hence non-goal).
  Storage of an installed home-screen web app is exempt from Safari's 7-day
  eviction, but still weaker than native — local logging must also push to the
  server promptly.
- Solo developer; web stack; UK English throughout.

## Approaches considered

- **A. Cross-platform native (Flutter), real apps on both stores.** Best
  feel, reliable future notifications, solid local DB. Cost: ~£80/yr Apple
  Developer Program (required for TestFlight — confirmed against Apple's
  current pages), store setup friction, slower first release. Rejected for
  now on cost and speed.
- **B. PWA + self-hosted sync backend on the homelab.** £0 in fees, no
  third party, installable on both phones within days, one codebase.
  Accepted iOS compromises above. **Chosen.**
- **C. Upgrade path (kept open, not part of v1):** the Postgres schema and
  event data survive a later Flutter rewrite unchanged, so if reminders ever
  enter scope the app can be wrapped natively and the fee paid then, with the
  data intact.

## Version cut (owner decision, 2026-12-29)

- **v1 (target: in daily use this week):** install to home screen on both
  phones; logging (Pee / Poo / Ate / Woke, place picker, optional time
  correction); offline-first sync; shared timeline; "pooed today?" badge.
- **Step 2 (immediately after v1):** meal→toilet and wake→toilet interval
  medians; outside-share trend; accidents/day trend. Everything logged in v1
  feeds these — the cut loses no data, it only defers the read-side.

## Decided (builder's calls unless flagged)

### Stack

- App: Vite + TypeScript + React + Tailwind CSS; `vite-plugin-pwa` for
  manifest + service worker.
- Local store: IndexedDB via Dexie; app is offline-first — every write hits
  IndexedDB instantly, then drains to the backend.
- Backend: small TypeScript API (Hono) — shares the event schema/types with
  the app; owns schema migrations; SSE endpoint for live partner updates.
  (PostgREST was considered as a no-custom-code alternative and dropped: no
  subscriptions, and the RLS/auth wiring is fiddlier than a tiny API.)
- Database: Postgres on the existing shared CNPG cluster `postgres`; a new
  `theo` database provisioned with the same init-container pattern the other
  homelab apps use.
- Auth: **pocket-id** (OIDC, passkey login). The API acts as OIDC client and
  keeps an HttpOnly cookie session (code exchange server-side, no tokens in
  JS).
- Deployment: homelab Kubernetes — static PWA assets and the API as small
  Deployments behind the existing ingress; manifests in `deploy/` in this
  repo, following the house conventions (Russell will point at one existing
  app's manifests as the template at plan time).

### Accounts, auth, and household

- Login via pocket-id passkeys (one per owner, on their own phone).
- The API's config lists the two allowed pocket-id subject IDs; both map to
  the single household. There is no signup, no join code, and no account
  surface — exactly two known identities.
- Entries carry the author's subject so they're attributable later if wanted;
  the UI does not show author in v1 unless trivial.

### Event model (append-only, immutable facts)

- Every event: client-generated UUID, household_id, author, `time` (when it
  happened — tap time unless corrected), `logged_at` (tap time), soft-delete
  tombstone flag.
- **Time correction:** tap an entry, nudge the time. Implemented as
  tombstone + replacement event, so the append-only invariant and the sync
  logic are untouched. Author-only.
- `feed`: time, amount (optional free text).
- `toilet`: time, kind (`pee` | `poo`), place (`outside` | `pad` |
  `accident`). Note: `accident` means inside and off-pad; `pad` is the
  sanctioned indoor spot and is *not* an accident.
- `wake`: time.

### Sync and conflicts

- Write locally first, queue, push when online; pull on app open/focus; the
  API pushes new events to the other phone over SSE while the app is visible.
- iOS has no reliable background sync — the contract is sync-on-open,
  sync-on-focus, sync-on-online-event. Sync never blocks logging.
- Events are immutable: no update conflicts exist. Deletes write tombstones;
  last-writer-wins per tombstone. Device clock is trusted at creation (minutes
  of skew acceptable); server receives device time as the event time.

### Insights (client-side over synced events; per the version cut: badge ships in v1, the rest is step 2)

- Median meal→toilet interval, split by pee/poo (configurable lookback, e.g.
  last 14 days).
- Median wake→toilet interval.
- "Pooed today?" badge: any poo event (any place) since local midnight.
  Resets at local midnight in v1; "since last wake" noted as a possible
  refinement.
- Progress: 7-day rolling share of toilet stops at `place = outside`, shown
  as a simple trend; accidents/day trend alongside.

### Logging UX

- Home screen: four large buttons — **Pee / Poo / Ate / Woke**.
- Toilet buttons open a one-tap place picker (Outside / Pad / Accident,
  Outside visually encouraged); kind is implied by which button was pressed.
- Ate records time; amount optional.
- Entries timestamped at tap; tap an entry in the timeline to view it,
  correct the time, or delete it (tombstone) — covers mistaps and
  late-discovered events.

## Left to the builder

- Exact visual design, dark mode, empty/loading states.
- Chart rendering approach (hand-rolled SVG vs. a small library).
- Service-worker caching strategy details and update flow ("new version
  available" prompt).
- Test approach (unit for interval math; one happy-path E2E for log → sync →
  second-device visibility).
- API details: session cookie lifetime, OIDC client registration in pocket-id,
  exact migration tooling.
- Kubernetes manifests in `deploy/` (kustomize) copying the house
  init-container database pattern — template to come from an existing homelab
  app's manifests at plan time.
