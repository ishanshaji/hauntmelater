---
inclusion: always
---

# Design system

Source of truth: the `:root` variables at the top of `src/style.css`. Use the variables; don't hard-code new colors.

## Colors (dark theme, `color-scheme: dark`)

| Variable | Value | Use |
|---|---|---|
| `--ground` | `#111512` | Page background |
| `--surface` | `#1a201b` | Cards, panels |
| `--raised` | `#232a23` | Raised controls, hovers |
| `--line` | `#343d34` | Borders, dividers |
| `--ink` | `#f0efeb` | Body text |
| `--muted` | `#bcc2b3` | Secondary text |
| `--faint` | `#a5ad9e` | Tertiary text (still must pass 4.5:1) |
| `--paper` | `#e8ecdc` | Ghosts, headings on art |
| `--accent` | `#d1e2a9` | Primary actions, focus, verdicts |
| `--warn` | `#f0c483` | Restless / soon |
| `--danger` | `#ff9c92` | Furious / Overdue, destructive actions |

Haunt_Level 0–3 maps to the `.level-0` … `.level-3` classes (ghost scale, opacity, motion). Color by Haunt_Level wherever a Reminder appears (cards, calendar cells, board cards, Ghost_Blocks).

## Fonts

- `--display`: `'Creepster', Georgia, serif`, weight 400. Headings, view titles and game verdicts only. Never body text, buttons or form fields.
- `--text`: `'Inter', system-ui, sans-serif`, weights 400 and 600. Everything else.
- Both load from Google Fonts in `index.html` with `display=swap`.
- Use `font-variant-numeric: tabular-nums` for countdowns, scores and counts.

## Layout

- Spacing tokens: `--radius: 12px`, `--gap: 16px`, `--gutter: clamp(24px, 3vw, 44px)` (16px at ≤540px).
- Every view must work from 360px wide to desktop with no horizontal scrolling.

## Accessibility rules (non-negotiable)

- **Contrast:** all text keeps at least 4.5:1 against its background, including text over the art in `public/art/` and fog effects. Check new color pairs before using them.
- **Flashing:** no element flickers or flashes more than 3 times per second (WCAG 2.3.1). Compute it from the `@keyframes` steps and duration.
- Keyboard access for every action (for example Board "Move to" menus, Alt+ArrowUp/Down for Blocks, number keys 1–9 in the Banish game). Visible focus.
- Toasts and live status go through an `aria-live="polite"` region. Use `.sr-only` for screen-reader-only text.

## Animation rules

- Existing keyframes: `float`, `drift`, `shiver`, `flicker`, `banish`, `fadeout`, `toast-in`, `ghost-flicker`. Reuse them before adding new ones.
- Motion escalates with Haunt_Level: slow float at Calm, drift at Restless, shiver/flicker at Furious, full-screen overlay at Overdue.
- Every new animation needs two off-switches:
  - `:root[data-gentle="1"] <selector> { animation: none; }`
  - `@media (prefers-reduced-motion: reduce) { <selector> { animation: none; } }`
- The global `prefers-reduced-motion` rule also removes transitions. Don't override it.

## Gentle_Mode rules

Gentle_Mode is set by `data-gentle="1"` on the root (and on `.game-layer` for mini games). It switches on automatically under `prefers-reduced-motion`. While on:

- No flicker, shiver, jump-scare or banish animation. Toasts appear without animation.
- Keep the theme: ghosts, art, copy and colors stay.
- Mini games run without flicker or sound and with the time limit doubled.
- Horror sounds are replaced by a soft chime (see below).

## Sound rules

Clips live in `public/audio/`: `hit-high.mp3`, `ghost-moan.mp3`, `hit-bassy.mp3`, `ambience.ogg`. Planning is pure (`src/sound.js`); playback is in `src/audio.js`.

- Stage cues: Restless → `hit-high`; Furious → `ghost-moan`; Overdue → `hit-bassy` then `ghost-moan`. At most one cue per Time_Stage per `dueAt`.
- Cue volume = `base × (0.5 + 0.5 × Haunt_Level / 3) × Master_Volume / 100`, base 0.4 / 0.7 / 1.0 for stages 1 / 2 / 3. Always within 0–1 and never lower at a higher Haunt_Level.
- **Sound toggle off:** play nothing at all.
- **Gentle_Mode on (Sound on):** replace every cue with one soft synthesized chime at 30% of Master_Volume, and stop the ambience loop.
- **Master_Volume:** 0–100 in steps of 10, default 70. Scales every cue and the ambience.
- Ambience (music on, Gentle_Mode off): `(0.10 + 0.08 × highest Haunt_Level) × Master_Volume / 100`, fading over 2 seconds when the level changes.
- **Audio_Unlock:** browsers block audio until the first pointer down or key down. Before that, show "Tap anywhere to let the ghosts speak" and on unlock play only the latest pending cue if its Reminder is still active and in the same stage.
- Overdue replays: every 5 minutes while the overlay and tab are visible, at most 3 replays per `dueAt`.
