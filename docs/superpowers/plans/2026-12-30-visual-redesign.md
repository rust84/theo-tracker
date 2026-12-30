# Visual Redesign (Warm & Playful) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restyle every Theo screen into the approved Warm & Playful theme (cream/honey/warm-brown) and replace all emoji with the chosen hand-drawn SVG icons — no behaviour changes.

**Architecture:** Design tokens defined once in `src/index.css` (Tailwind v4 `@theme`), a single `icons.tsx` module holding the four approved SVG components, and per-component Tailwind restyling that keeps all logic, labels, and data attributes identical.

**Tech Stack:** Tailwind CSS v4 `@theme` tokens, React 19, inline SVG (no icon library).

**Spec:** `docs/superpowers/specs/2026-12-30-visual-redesign-design.md` (approved 2026-12-30; mockups in `.superpowers/brainstorm/135684-1798627783/content/`)

## Global Constraints

- UK English; the pinned copy is unchanged: **Pee / Poo / Ate / Woke**, **Outside / Pad / Accident**, **Cancel**, **Keep it**, **Confirm delete?**, **Logged ✓**, **Install Theo**.
- No functional changes: same event shapes, same flows, same handlers. Markup and styling only.
- All 107 unit tests and the Playwright E2E stay green. The E2E asserts the Outside place chip keeps the `bg-green-600` class — keep green-600 on Outside chips (it is semantically correct in the warm palette too).
- Every decorative SVG is `aria-hidden="true"` and not focusable.
- Icons are the approved drawings reproduced verbatim (paths below); colours come from the tokens, not ad-hoc hex inside components.

## Review Focus

- **Contrast on pastel pairings** — e.g. white text on `#F2C879` would fail; ink-on-pastel must stay readable. Not unit-testable: verified by the mobile screenshot check in Task 4.
- **Screen-reader silence on decorative icons** — every icon renders `aria-hidden`; pinned by the icons test in Task 1.
- **Pinned copy intact** — a restyle must not rename a button; pinned by existing LogButtons/PlacePicker tests.
- **The E2E green-class dependency** — the Outside chip keeps `bg-green-600`; pinned by the existing E2E staying green without edits in Task 4.
- **Badge stays legible in both states** — "No" (honey) vs "Yes" (green-600 family) must remain visually distinct; verified by the Task 4 screenshot check.

---

### Task 1: Design tokens + icon components

**Files:**
- Modify: `packages/app/src/index.css`
- Create: `packages/app/src/ui/icons.tsx`
- Test: `packages/app/test/icons.test.tsx`

**Interfaces:**
- Produces (consumed by Tasks 2–3):
```tsx
export function PeeIcon({ size = 30 }: { size?: number })   // single drop, blue
export function PooIcon({ size = 30 }: { size?: number })   // kawaii swirl, big eyes + blush
export function AteIcon({ size = 30 }: { size?: number })   // bowl, kibble raining in
export function WokeIcon({ size = 30 }: { size?: number })  // alarm clock
```
All four render `<svg aria-hidden="true" focusable="false" width={size} height={size}>`.
- `index.css` gains (after `@import "tailwindcss";`):
```css
@theme {
  --color-cream: #FDF6EC;
  --color-ink: #8B5E34;
  --color-honey: #F2C879;
  --color-pee-soft: #EAF2FB;
  --color-poo-soft: #F7E8D4;
  --color-ate-soft: #FCF0D8;
  --color-woke-soft: #F3EBFA;
}
```
- Icon artwork (verbatim from the approved mockups; these exact paths):
  - **PeeIcon** fill `#6FA8DC`: `<path d="M12 2.2C12 2.2 5.2 9.9 5.2 14.7a6.8 6.8 0 0 0 13.6 0C18.8 9.9 12 2.2 12 2.2Z"/>` + highlight `<ellipse cx="9.1" cy="14.8" rx="1.7" ry="2.5" fill="#AECCF2" transform="rotate(-18 9.1 14.8)"/>`
  - **PooIcon** fills `#A9714B` / `#B98355` / `#C79A6B`: `<ellipse cx="12" cy="17.6" rx="7.6" ry="4.4"/>`, `<circle cx="12" cy="12.6" r="4.4"/>`, `<circle cx="12" cy="8.2" r="2.8"/>`, `<circle cx="14.8" cy="6.4" r="1.6"/>`; eyes `<ellipse cx="10.1" cy="12.6" rx="1.35" ry="1.7"/>` + `<ellipse cx="13.9" cy="12.6" rx="1.35" ry="1.7"/>` (ink `#5C3A1E`) with white highlights `<circle cx="10.5" cy="12.1" r="0.5"/>` / `<circle cx="14.3" cy="12.1" r="0.5"/>`; blush `<circle cx="7.9" cy="14.6" r="1.1" fill="#E8A161" opacity="0.7"/>` / `<circle cx="16.1" cy="14.6" r="1.1" fill="#E8A161" opacity="0.7"/>`; smile `<path d="M10.8 15.4c.7.8 1.7.8 2.4 0" fill="none" stroke="#5C3A1E" stroke-width="1.1" stroke-linecap="round"/>`
  - **AteIcon** (kibble `#A9714B`/`#B98355`/`#C79A6B` at `(7.4,6.8)` `(12,5.6)` `(16.4,7.4)` `(9.8,9.4)` `(14.2,9.8)` r 1.3): bowl `<path d="M4.6 13h14.8a7.4 6.2 0 0 1-14.8 0Z" fill="#F2C879" stroke="#8B5E34" stroke-width="1.4"/>` + rim `<rect x="3.4" y="11.4" width="17.2" height="2.4" rx="1.2" fill="#8B5E34"/>`
  - **WokeIcon**: rays `<path d="M12 7.2V4.6"/>`, `<path d="M6.4 9.4 4.8 7.8"/>`, `<path d="M17.6 9.4 19.2 7.8"/>` (stroke `#E8A161`, width 1.8, round caps); bells `<circle cx="6.4" cy="5.6" r="1.9"/>` / `<circle cx="17.6" cy="5.6" r="1.9"/>` fill `#E8A161`; face `<circle cx="12" cy="12.6" r="6.6" fill="#F2C879" stroke="#8B5E34" stroke-width="1.6"/>`; hands `<path d="M12 9.8v3l2.2 1.4" fill="none" stroke="#5C3A1E" stroke-width="1.6" stroke-linecap="round"/>`

- [ ] **Step 1: Write the failing test** — `test/icons.test.tsx` (`// @vitest-environment jsdom`), rendering each component via `render(<PeeIcon />)` etc.:
```ts
it('renders the four icons as decorative svg', () => {
  for (const Icon of [PeeIcon, PooIcon, AteIcon, WokeIcon]) {
    const { container } = render(<Icon />)
    const svg = container.querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg).toHaveAttribute('aria-hidden', 'true')
    expect(svg).toHaveAttribute('focusable', 'false')
  }
})
it('accepts a size override', () => {
  const { container } = render(<PeeIcon size={17} />)
  expect(container.querySelector('svg')).toHaveAttribute('width', '17')
})
```
- [ ] **Step 2: Run** `pnpm -C packages/app test` — new file FAILs (module missing).
- [ ] **Step 3: Implement** `icons.tsx` with the verbatim artwork + the `@theme` block in `index.css`.
- [ ] **Step 4: Run** `pnpm -C packages/app test` — PASS (existing suites untouched); `pnpm -C packages/app exec tsc --noEmit` clean.
- [ ] **Step 5: Commit** `git commit -m "design tokens and warm svg icon set"`.

### Task 2: Home screen restyle (LogButtons, badge, InstallHint, App shell)

**Files:**
- Modify: `packages/app/src/ui/LogButtons.tsx`, `packages/app/src/ui/InstallHint.tsx`, `packages/app/src/App.tsx`

**Interfaces:**
- Consumes: Task 1 icons + tokens. All handlers, guards (`pendingRef`, ack windows), labels, and data attributes stay exactly as they are.

- [ ] **Step 1: Restyle (no logic edits):**
  - `App.tsx`: wrap content in `<main className="min-h-screen bg-cream p-4 max-w-md mx-auto">`; badge section becomes a honey pill (`bg-honey text-ink rounded-2xl px-4 py-3` with heading "Pooed today?" small, value bold); keep "Checking…"/"Yes"/"No" strings.
  - `LogButtons.tsx`: `buttonClass` → pastel tiles (`bg-{type}-soft` per type, `text-ink`, `rounded-2xl`, `min-h-24`, icon above label via the Task 1 components at size 30); "Logged ✓" state keeps the tile but adds a honey ring (`ring-2 ring-honey`); page grid on cream.
  - `InstallHint.tsx`: honey card styling (`bg-honey/40 text-ink rounded-2xl`), copy unchanged.
- [ ] **Step 2: Run** `pnpm -C packages/app test` — all existing log-buttons/app tests PASS unchanged (labels, guards, DB state assertions).
- [ ] **Step 3: Run** `pnpm -C packages/app build` — PASS (type gate).
- [ ] **Step 4: Commit** `git commit -m "warm home screen: tiles, badge pill, install hint"`.

### Task 3: Sheets + timeline restyle

**Files:**
- Modify: `packages/app/src/ui/PlacePicker.tsx`, `packages/app/src/ui/AteSheet.tsx`, `packages/app/src/ui/EntrySheet.tsx`, `packages/app/src/ui/Timeline.tsx`

**Interfaces:**
- Consumes: Task 1 icons; Task 2 tokens. **Keep `bg-green-600 text-white` on the Outside place chip** (E2E depends on the class) — the warm restyle applies to Pad/Accident chips and surrounding surfaces.

- [ ] **Step 1: Restyle (no logic edits):**
  - `PlacePicker.tsx`: heading "Pee or Poo?" contextual question style (keep existing heading text if present — do NOT change copy), tiles on cream, Outside keeps `bg-green-600 text-white`, Pad `bg-poo-soft text-ink`, Accident `bg-red-100 text-red-800`, Cancel as outlined ink button.
  - `AteSheet.tsx`: cream card, honey Save button (ink text), Cancel outlined; amount input styled with `rounded-xl border-ink/30`.
  - `EntrySheet.tsx`: cream card, `datetime-local` styled like the amount input, Delete stays destructive red text, Cancel outlined; two-step confirm copy unchanged.
  - `Timeline.tsx`: day headers as small ink uppercase labels; rows become white rounded cards with the Task 1 icon (size 17) replacing the emoji via `iconFor` returning the component, time in semibold ink, place chips keep `bg-green-600` (Outside) / amber / red; "No entries yet" and "Loading entries…" copy unchanged; keep `data-event-type` / `data-place` attributes.
- [ ] **Step 2: Run** `pnpm -C packages/app test` — PASS (timeline/app tests unchanged; they assert roles, text, and data attributes).
- [ ] **Step 3: Commit** `git commit -m "warm sheets and timeline with svg icons"`.

### Task 4: Verify — suite, E2E, and visual check

**Files:** none (verification only)

- [ ] **Step 1:** `pnpm -r --workspace-concurrency=1 run test` — 107+ tests PASS.
- [ ] **Step 2:** `pnpm -C packages/app test:e2e` — PASS unchanged (green-chip class kept deliberately).
- [ ] **Step 3: Visual check** — serve the built app (`pnpm -C packages/app exec vite preview --port 4173`) and, via the Chrome DevTools browser at Pixel viewport (`412x915x2.625,mobile,touch`), screenshot `http://localhost:4173/` authenticated or the pre-auth shell, and confirm: cream background, pastel tiles with the new icons, honey badge pill, icon-bearing timeline; contrast readable. Fix small styling misses found here (same commit style), then re-shoot.
- [ ] **Step 4: Commit** any fix-up as `git commit -m "visual polish from mobile screenshot review"` (skip if nothing found).
