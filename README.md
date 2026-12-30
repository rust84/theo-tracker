# Theo

A self-hosted puppy house-training tracker. Two owners log their puppy's
feeds, toilet stops, and wake-ups from their phones in a couple of taps —
including from the garden with no signal — and both always see the same
timeline. Theo learns his rhythms (how long after eating or waking he
typically goes), answers "has he pooed today?" at a glance, and shows whether
toilet stops are trending from the indoor pad to outside.

Built for one household and one puppy. No accounts, no third-party services:
it runs entirely on a homelab Kubernetes cluster behind a Cloudflare tunnel.

## How it works

- **Offline-first PWA** (React 19 + Vite + Tailwind, installed to the home
  screen on Android and iOS). Every tap writes an immutable event to IndexedDB
  instantly; the app never waits for the network to log.
- **Small API** (Hono + Postgres) that receives batches of events, hands out
  `seq`-cursor pulls, and pushes live updates over Server-Sent Events.
- **Sync with no conflicts.** Events are append-only facts identified by
  client-generated UUIDs. Deletes and time corrections are tombstones; the
  server's conflict upsert can only raise a tombstone (never clear one), and
  the first flip advances the row's `seq` so caught-up devices see it.
- **Auth** via [pocket-id](https://pocket-id.io/) passkeys (OIDC). Exactly two
  subjects are allowlisted — there is no signup or account UI. The API holds
  an HttpOnly cookie session.
- **Insights** are computed on-device from the synced event log. v1 ships the
  pooed-today badge; meal→toilet and wake→toilet medians and progress trends
  are the planned next step (the data is already being collected).

Full design rationale: [`docs/superpowers/specs/2026-12-29-puppy-tracker-design.md`](docs/superpowers/specs/2026-12-29-puppy-tracker-design.md),
implementation plan: [`docs/superpowers/plans/2026-12-29-puppy-tracker-v1.md`](docs/superpowers/plans/2026-12-29-puppy-tracker-v1.md).

## Repository layout

```
packages/shared   Event types + zod schemas shared by app and API
packages/api      Hono API: auth, batch push, pull + SSE, migrations
packages/app      The PWA: logging UI, Dexie store, sync engine, timeline
deploy/           Flux manifests (app-template HelmRelease, ExternalSecret)
.github/          CI: test → publish images to ghcr.io
```

## Development

Requires Node 22 and pnpm 12.

```sh
pnpm install
pnpm test                # all unit tests (shared 6, api 41, app 60)
```

Package-level commands:

```sh
pnpm -C packages/api test          # API tests (need the test database, below)
pnpm -C packages/app test          # app unit tests (no database needed)
pnpm -C packages/app build         # typecheck + production build
pnpm -C packages/api build         # typecheck + esbuild bundle to dist/
```

### Test database

The API's integration tests need Postgres on `localhost:54329`:

```sh
docker compose -f packages/api/docker-compose.test.yml up -d --wait
```

### End-to-end test

One Playwright test proves the whole loop: Alice logs a poo on one phone and
Bob sees it on the other, Bob logs a pee and Alice sees it after reload, then
Alice deletes her entry and Bob sees it disappear, and a cleared-cookie phone
is pushed to re-login instead of a cached shell. It starts its own preview
server, API, and (via global setup) the test database:

```sh
pnpm -C packages/app test:e2e     # pretest builds the app first
```

The E2E uses the dev-only `/auth/bypass` login, which the API only exposes
when `NODE_ENV` is `test` or `development` — it cannot arm in the production
image.

### Interactive development

Start the test database (above), then in two terminals:

```sh
pnpm -C packages/api start                          # API on :8787
pnpm -C packages/app exec vite                      # app on :5173 (proxies /api, /auth)
```

Sign in with `/auth/bypass?sub=alice` — set `AUTH_BYPASS_SUBJECTS` and
`NODE_ENV=test` in the API environment to enable it.

## Deployment

Deployment targets a Flux-managed Kubernetes cluster with:

- [CloudNativePG](https://cloudnative-pg.io/) shared cluster named `postgres`
- [pocket-id](https://pocket-id.io/) as OIDC provider
- [external-secrets](https://external-secrets.io/) backed by 1Password
- Gateway API HTTPRoutes through `envoy-external` (the Cloudflare tunnel path)

`deploy/` contains the app-template HelmRelease, ExternalSecret, and
kustomization; `deploy/ks.yaml` is the Flux Kustomization to wire into your
GitOps repo at `kubernetes/apps/home/theo/`.

CI (`.github/workflows/build.yml`) runs the unit tests and publishes
`ghcr.io/rust84/theo-api` and `ghcr.io/rust84/theo-web` (tag `main` on branch
pushes, the git tag on `v*`).

First-boot order on the cluster: ExternalSecret materialises `theo-secret`
from 1Password → postgres-init creates the `theo` database → the API runs its
migrations and serves. If configuration is missing, the API pod fails loudly
rather than half-serving — check `kubectl logs deploy/theo-api` for the
missing key.

## Configuration

All via environment (the ExternalSecret template in `deploy/externalsecret.yaml`
lists the keys; the 1Password `theo` item supplies the values):

| Key | Meaning |
| --- | ------- |
| `DATABASE_URL` | Postgres connection string (CNPG `postgres-rw`, database `theo`) |
| `SESSION_SECRET` | HMAC key for the session cookie |
| `HOUSEHOLD_SUBJECTS` | The two pocket-id subject IDs allowed to log in |
| `HOUSEHOLD_ID` | Household identifier (default `theo`) |
| `OIDC_ISSUER` / `OIDC_CLIENT_ID` / `OIDC_CLIENT_SECRET` | pocket-id client registration |
| `BASE_URL` | Public base URL, used for the OIDC redirect |
| `SSE_TICK_MS` | Live-update poll interval, clamped to ≥100 ms (default 2000) |

## Troubleshooting

**"You're not allowed to access this service" (pocket-id screen).** The
pocket-id client is restricted to specific users — add the user under the
client's allowed users, or clear the restriction. This happens *before* Theo
sees anything.

**Plain-text `Forbidden` after pocket-id accepts the login.** The subject in
the token isn't in `HOUSEHOLD_SUBJECTS`. The API logs rejected subject IDs:

```sh
kubectl logs deploy/theo-api | grep 'subject not in household'
```

Copy the printed ID into the 1Password `theo` item (`HOUSEHOLD_SUBJECTS`,
comma-separated), then `kubectl rollout restart deploy/theo-api` — pods read
the secret at boot, so edits need a restart.

**"The passkey prompt was closed before you finished" (Android).** Unlock
1Password **before** attempting login, use Chrome, and pick the 1Password
option in Android's passkey sheet — closing or backgrounding the sheet
mid-prompt is what produces this error.

**Rollout restart didn't pick up the new image.** The manifests reference the
mutable `main` tag with `pullPolicy: Always`; a restart only pulls the
current digest after Flux has synced — check the CI run for the image you
expect and Flux's sync status.
