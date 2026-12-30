# Theo visual redesign — short design

Date: 2026-12-30
Status: awaiting approval

## Intent and why

The v1 UI is functionally complete but visually bare — default browser
styling, gray buttons, emoji icons. Restyle the app in the approved
**Warm & Playful** direction (cream `#FDF6EC` background, honey `#F2C879`
accents, warm browns `#8B5E34`/`#A9714B`, pastel button tints, rounded
everything) and replace all emoji with the hand-drawn SVG icon set Russell
picked per button: single drop (Pee), max-kawaii swirl (Poo), kibble-rain
bowl (Ate), alarm clock (Woke).

## Goals

- Every screen (home, place picker, ate sheet, entry sheet, timeline,
  install hint) wears the warm theme consistently.
- Buttons and timeline rows use the chosen SVG icons at the sizes mocked.
- The pooed-today badge reads as a honey pill ("💩 Poo today: not yet" style).
- Still passes all 107 tests and the E2E; accessibility unchanged (labels,
  roles, contrast AA on the pastel pairings).

## Non-goals

- Dark mode (deferred; light warm theme only).
- Any functional/behavioural change — markup and styling only (plus
  `aria-hidden` on decorative SVGs).
- New screens or illustrations beyond the chosen four icons + existing paw.

## Approaches considered

1. **Light warm theme only** (chosen) — matches the approved mockup exactly.
2. Warm theme + dark variant — doubles the token work for v1 polish; deferred.
3. Deeper restructure (illustrated header, animated paws, custom font) —
   beyond "a little flair"; rejected as scope creep.

## Decided

- Icons live in one module (`src/ui/icons.tsx`) exporting the four SVG
  components (plus the existing paw stays as the PWA icon only).
- Design tokens (colours, radii) defined once in `src/index.css` via
  Tailwind v4 `@theme`; components reference tokens, not hard-coded hex.
- Emoji removed everywhere (buttons, timeline, badge pill).

## Left to the builder

- Exact Tailwind class choices per component, spacing rhythm, sheet styling
  detail — within the warm token palette.
