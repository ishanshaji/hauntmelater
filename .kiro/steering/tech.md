---
inclusion: always
---

# Tech

## Stack

- Vite 5 + vanilla JavaScript (ES modules, `"type": "module"`). No framework, no TypeScript, no runtime dependencies.
- PWA: `public/manifest.webmanifest` and `public/sw.js` (offline cache). Change the cache name whenever the cache list changes, and keep every file in `public/audio/` in it.
- Persistence: `localStorage` only, keys `hml.reminders.v1`, `hml.pages.v1`, `hml.settings.v1` (corrupt data is copied to `hml.*.corrupt`).
- Tests: Vitest 2 + fast-check 3. Deploy target: Netlify (`npm run build`, publish `dist`).
- Node.js 20 or newer.

## Commands

```
npm install
npm run dev      # Vite dev server
npm test         # vitest run (single pass, exits)
npm run build    # production build to dist/
```

## File structure

```
index.html            entry, fonts, manifest link
public/               static assets: art/, audio/, icon.svg, manifest, sw.js
src/main.js           boot, shared state, render(), event delegation, tick
src/style.css         all styles and design tokens
src/logic.js          pure: time stage, haunt level, snooze, exorcise, validation, countdown
src/<domain>.js       pure logic per domain (backup, calendar, sound, undo, overlay, ...)
src/games/*.js        pure game logic (rng.js Seeded_RNG, banish.js, ...)
src/store.js          localStorage read/write + migrate()
src/router.js         hash router (#/calendar, #/board, ...)
src/audio.js          Sound_Engine (plays planned cues)
src/notify.js         System_Notification show/click
src/ghosts.js         ghost artwork/markup per type
src/views/*.js        one module per view, returns HTML strings
tests/<module>.test.js  one test file per module
.kiro/specs/          requirements, design, tasks
```

See the module table in `.kiro/specs/haunt-me-later-refinement/design.md` for planned modules.

## Pure-logic rule

- Anything that computes a result goes in a pure module: no DOM, no `localStorage`, no audio, no `Date.now()`, no `Math.random()`.
- Pass the current time as `now` (ms) and randomness as a numeric `seed` (use `src/games/rng.js`).
- Pure functions return new objects; don't mutate inputs.
- Effects stay thin: `store.js` (storage), `audio.js` (sound), `notify.js` (notifications), `views/*` and `main.js` (DOM).
- Views return HTML strings; controllers in `main.js` update state and call `render()`. Escape user text before putting it in HTML.
- Keep `src/logic.js` backward compatible. Add new domains as new files instead of growing it.

## Test conventions

- Every pure module gets a `tests/<module>.test.js` with unit tests (specific examples, edge cases) and fast-check property tests.
- Each property test covers exactly one numbered property from `design.md`, runs at least 100 times (`{ numRuns: 100 }` or more), and is tagged:

  ```js
  // Feature: haunt-me-later-refinement, Property N: <property title>
  describe('Property N: <property title>', () => {
    /** **Validates: Requirements X.Y** */
  ```

- Write generators that produce only valid inputs (valid Reminders, Pages, times) instead of filtering.
- No mocks of the logic under test. Tests call the real functions with explicit `now` and `seed`.
- Existing tests in `tests/logic.test.js` must keep passing. `npm test` must exit 0 before a task is done.
