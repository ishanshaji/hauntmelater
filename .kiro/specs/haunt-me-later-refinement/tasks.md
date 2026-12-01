# Implementation Plan: Haunt Me Later Refinement

## Overview

This plan extends the existing Vite + vanilla JavaScript MVP in the build order from the design: P0 first (7 → 17 → 19 → 4 → 24 → 16 → 20 → 13 → 12 → 8–11), then P1 in the listed order (15 → 21 → 18 → 5 → 6 → 2 → 1 → 3 → 14), then P2 stretch (22 → 23). Each feature starts with a pure module in `src/` (no DOM, storage, audio or clock access; `now` and `seed` passed in), followed by its fast-check property tests in `tests/`, then the view/controller wiring in `src/main.js` or `src/views/*.js`. Property tests use at least 100 runs and carry the comment `// Feature: haunt-me-later-refinement, Property {number}: {property_text}`. `src/logic.js` and `tests/logic.test.js` stay unchanged and must keep passing.

P0 and P1 tasks, including their property tests, are required (Requirement 12.2). Only P2 stretch sub-tasks are optional.

## Tasks

### P0 Must-have

- [x] 1. Data safety and schema migration (Requirement 7)
  - [x] 1.1 Extend `src/store.js` with migration, pages and new settings
    - Add `defaultSettings` fields `masterVolume:70`, `ritualMode:false`, `ritualGame:'banish'`, `showBanished:false`, `bestScores:{banish:0,typing:0,memory:null}`; keep the spread-over-defaults merge
    - Export pure `migrate(raw)` returning `{ list, corrupt }`: fill `recurrence:'none'`, `progress:'todo'` (active only), `bargained:false`; leave every MVP field untouched; return `corrupt` when the raw value is not a JSON array of objects
    - `loadReminders()` parks corrupt raw values under `hml.reminders.corrupt`; add `loadPages()` / `savePages()` for `hml.pages.v1` parking corrupt values under `hml.pages.corrupt`
    - Make `saveReminders()` and `savePages()` catch write errors and return `true`/`false`
    - Create `src/backup.js` with pure `buildBackup(reminders, pages, settings, now)` returning `{version:2, exportedAt, reminders, pages, settings}` (import logic comes in task 21)
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5, 1.1_

  - [x] 1.2 Write property test for store migration in `tests/store.test.js`
    - **Property 1: Migration preserves existing fields**
    - Generate MVP-schema reminders with fast-check; assert every original field is unchanged and only defaults are added
    - **Validates: Requirements 7.7**

  - [x] 1.3 Write unit tests for corrupt data handling in `tests/store.test.js`
    - Test `migrate` with non-JSON, a JSON object, and an array containing non-objects; each returns an empty list and the raw string as `corrupt`
    - Test that `recurrence` and `bargained` defaults apply to done reminders and `progress` applies only to active ones
    - _Requirements: 7.1, 7.2, 7.3, 7.4, 7.5_

  - [x] 1.4 Wire load and save-failure banner in `src/main.js`
    - Load pages and reminders through the new Store functions at boot
    - When a save returns `false`, show "Couldn't save. Export a backup now." with an Export button that downloads `buildBackup(...)` as `haunt-me-later-backup-YYYY-MM-DD.json`
    - _Requirements: 7.6, 1.1_

- [x] 2. Haunted sound notifications (Requirement 17)
  - [x] 2.1 Create pure `src/sound.js`
    - Export `STAGE_CLIPS` (`1:['hit-high']`, `2:['ghost-moan']`, `3:['hit-bassy','ghost-moan']`)
    - Implement `cueVolume(stage, hauntLevel, masterVolume)` as `base × (0.5 + 0.5 × level/3) × mv/100` with base 0.4/0.7/1.0, clamped to 0..1
    - Implement `planCue(reminder, now, { gentle, masterVolume })` returning `{clips, volume}` or `null`; gentle returns a single `'chime'` clip at `0.3 × mv/100`
    - Implement `pendingSoundStages(reminder, now)` returning stages 1–3 reached but not yet in `notifiedStages`, at most one per stage
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.6, 12.1_

  - [x] 2.2 Write property test for cue volume in `tests/sound.test.js`
    - **Property 15: Sound cue volume is bounded and monotonic in haunt level**
    - **Validates: Requirements 17.10**

  - [x] 2.3 Write property test for per-stage dedupe in `tests/sound.test.js`
    - **Property 16: At most one sound cue per time stage**
    - Simulate increasing `now` values with a fixed `dueAt`, marking each planned stage as notified; assert no stage is planned twice
    - **Validates: Requirements 17.11**

  - [x] 2.4 Extend `src/audio.js` into the Sound_Engine
    - Resolve clip names to `public/audio/*.mp3`, play clips in sequence at the planned volume, synthesize the gentle chime with Web Audio
    - Play nothing while the Sound setting is off; stop the ambience loop while Gentle_Mode is on
    - Track Audio_Unlock on first `pointerdown`/`keydown`; queue cues before unlock and expose `onLocked` so the controller can show the banner; on unlock play the most recent pending cue if the reminder is still active and in the same Time_Stage
    - _Requirements: 17.1, 17.2, 17.3, 17.5, 17.6, 17.8_

  - [x] 2.5 Create `src/notify.js` and update `public/sw.js`
    - Show a System_Notification for Time_Stage 2 and 3 with the type's ghost line, `tag` set to the reminder `id`, only when permission is granted (no throw otherwise)
    - Add a `notificationclick` handler in `public/sw.js` that focuses or opens the app window and posts the reminder `id`
    - _Requirements: 17.9_

  - [x] 2.6 Wire sound and notifications into `src/main.js`
    - On each tick, use `pendingSoundStages` and `planCue`, play through the engine, call `notify.js`, and record stages in `notifiedStages`
    - Show the "Tap anywhere to let the ghosts speak" banner while locked
    - Add a Master_Volume slider (0–100, step 10) and a Test sound button playing the Time_Stage 3 cue in Settings
    - Replay the Time_Stage 3 cue every 5 minutes while overdue, overlay visible and tab visible, up to 3 replays per `dueAt`
    - Open the reminder when the service worker posts a notification click
    - _Requirements: 17.7, 17.8, 17.9, 17.12_

- [x] 3. Overdue overlay "Hide for now" (Requirement 19)
  - [x] 3.1 Create pure `src/overlay.js`
    - Implement `hideOverlay(hiddenUntil, id, now)` returning a new `{ [id]: untilMs }` map set to `now + 5 min`, never touching the reminder
    - Implement `overlayTargets(activeList, hiddenUntil, now)` returning overdue reminders whose hide time has passed or is absent
    - _Requirements: 19.2, 19.4, 12.1_

  - [x] 3.2 Write property test for hide no-op in `tests/overlay.test.js`
    - **Property 17: Hiding the overlay is a no-op on the reminder**
    - **Validates: Requirements 19.5**

  - [x] 3.3 Wire Hide for 5 minutes in `src/main.js`
    - Add the button next to Exorcise and Haunt me later; keep `hiddenUntil` in memory only so a reopened app shows the overlay again
    - Keep the card at the Overdue stage and pause the 17.12 replays while hidden; re-show the overlay after 5 minutes on tick
    - _Requirements: 19.1, 19.2, 19.3, 19.4_

- [x] 4. Undo and resurrection (Requirement 4)
  - [x] 4.1 Create pure `src/undo.js`
    - Implement `snapshot(reminders, pages)` and `restore(snapshot)` returning deep copies, so Undo restores the exact prior state including removal of any spawned next occurrence
    - Implement `resurrectDraft(tombstone, now)` returning title, note, type, recurrence and `dueAt = now + 24 h`
    - _Requirements: 4.2, 4.3, 12.1_

  - [x] 4.2 Write unit tests for undo helpers in `tests/undo.test.js`
    - Test that `restore(snapshot(x))` deep-equals `x` and is not affected by later mutation of `x`
    - Test `resurrectDraft` fields and the 24-hour due time
    - _Requirements: 4.2, 4.3_

  - [x] 4.3 Add the Undo_Toast to `src/main.js` and `src/style.css`
    - Take a snapshot before Exorcise and delete reminder; show the toast for 8 seconds in an `aria-live="polite"` region; Undo restores and saves the snapshot
    - Disable the toast animation while Gentle_Mode is on or `prefers-reduced-motion` is set
    - Expose a reusable `withUndo(label, action)` helper for later page deletes and board moves
    - _Requirements: 4.1, 4.2, 4.5, 4.6_

  - [x] 4.4 Add Resurrect and Delete to Graveyard tombstones in `src/main.js`
    - Resurrect opens the Summon form pre-filled from `resurrectDraft`
    - Delete asks for confirmation, removes the reminder from storage and shows the Undo_Toast
    - _Requirements: 4.3, 4.4, 4.1_

- [x] 5. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 6. Navigation and responsive layout (Requirement 24)
  - [x] 6.1 Create `src/router.js`
    - Export `VIEWS`, `viewFromHash(hash)` (unknown or empty hash → `'home'`) and `hashFor(view)`
    - _Requirements: 24.3_

  - [x] 6.2 Write unit tests for the router in `tests/router.test.js`
    - Test every view round-trips through `hashFor` and `viewFromHash`, and that unknown hashes fall back to `home`
    - _Requirements: 24.3_

  - [x] 6.3 Wire hash routing and the Navigation_Bar
    - In `src/main.js`, sync the `view` variable with `location.hash` on load and on `hashchange`; render nav entries only for implemented views
    - In `src/style.css`, show a bottom bar with icon and label under 600px, fluid layout from 360px with no horizontal scroll, 4.5:1 text contrast, and no flicker under Gentle_Mode or `prefers-reduced-motion`
    - _Requirements: 24.1, 24.2, 24.3, 24.4, 24.5, 24.6_

- [x] 7. Calendar view (Requirement 16)
  - [x] 7.1 Create pure `src/calendar.js`
    - Implement `monthGrid(year, month)` (42 local dates, Monday first), `weekGrid(date)` (7 dates, Monday first)
    - Implement `bucketByDay(reminders, grid, field)` keyed by local `YYYY-MM-DD`, sorted by time within each day, using `dueAt` for active and `completedAt` for tombstones
    - Implement `newReminderTimeFor(dayDate, now)` returning 09:00 that day or the next whole hour when 09:00 has passed
    - _Requirements: 16.1, 16.2, 16.4, 16.6, 12.1_

  - [x] 7.2 Write property test for month grid in `tests/calendar.test.js`
    - **Property 13: Month grid shape invariant**
    - **Validates: Requirements 16.8**

  - [x] 7.3 Write property test for day bucketing in `tests/calendar.test.js`
    - **Property 14: Calendar bucketing places each reminder once**
    - **Validates: Requirements 16.9**

  - [x] 7.4 Write unit tests for `newReminderTimeFor` in `tests/calendar.test.js`
    - Test a future day (09:00), today before 09:00 (09:00), and today after 09:00 (next whole hour)
    - _Requirements: 16.4_

  - [x] 7.5 Create `src/views/calendar.js` and route it from `src/main.js`
    - Render the month grid with Previous, Next and Today controls; color items by Haunt_Level; show 3 items plus a "+N more" link
    - Empty-area click on today or later opens Summon with `newReminderTimeFor`; clicking a reminder opens the edit form (an edit, not a snooze)
    - Add the Show banished toggle (settings `showBanished`) with dimmed tombstones; mark today and give each Day_Cell an `aria-label` with date and count
    - Add calendar styles to `src/style.css`
    - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 24.4_

- [x] 8. Banish mini game (Requirement 20)
  - [x] 8.1 Create `src/games/rng.js` and `src/games/banish.js`
    - `makeRng(seed)` with `next()` and `int(maxExclusive)` (deterministic, e.g. mulberry32)
    - `spawnSequence(seed, count)` returning cell indices 0..8; `banishScore(hits, misses)` as `max(0, hits×100 − misses×25)`; `banishWin(hits, hauntLevel, practice)` with threshold `5 + 2×level` or 5 for practice
    - _Requirements: 20.1, 20.4, 12.1_

  - [x] 8.2 Write property test for banish scoring and spawns in `tests/games.test.js`
    - **Property 18: Banish scoring and spawn determinism**
    - **Validates: Requirements 20.9**

  - [x] 8.3 Create the Banish_Game screen in `src/views/games.js`
    - 3×3 grid, one ghost at a time from `spawnSequence`, new ghost every 800 ms for 15 s; tap or keys 1–9 count hits, empty cells count misses
    - Skip button on the screen; under Gentle_Mode no flicker or sound and the time limit doubles
    - Return a promise resolving to `{ result:'win'|'loss'|'skip', score }`; add game styles to `src/style.css`
    - _Requirements: 20.1, 20.2, 20.3, 20.8_

  - [x] 8.4 Wire Ritual_Mode and Bargain in `src/main.js`
    - Add a Ritual_Mode toggle in Settings; when on, Exorcise runs the game and completes after a win or Skip
    - Add Bargain to the overdue overlay when `bargained` is `false`: a win sets `dueAt = now + 10 min` and `bargained = true` with `snoozeCount` unchanged; a loss sets `bargained = true` only and shows "The ghost refuses your bargain."
    - _Requirements: 20.5, 20.6, 20.7_

- [x] 9. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 10. Haunted pages and blocks (Requirement 13)
  - [x] 10.1 Create pure `src/pages.js`
    - Export `BLOCK_KINDS` and `PAGE_ICONS` (at least 8 spooky emoji)
    - Implement `newPage(now, id, parentId=null)` ("Untitled grimoire" with one empty `text` block), `insertBlockAfter`, `deleteBlock`, `moveBlock(blocks, id, 'up'|'down')`, `convertPrefix(block)` for `# `, `## `, `[] `, `---`
    - Implement `topLevelPages(pages)` sorted by `updatedAt` desc and `descendants(pages, id)`
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.11, 13.12, 12.1_

  - [x] 10.2 Write property test for block insert/delete in `tests/pages.test.js`
    - **Property 9: Block insert/delete round-trip**
    - **Validates: Requirements 13.9**

  - [x] 10.3 Write property test for block moves in `tests/pages.test.js`
    - **Property 10: Block move preserves ids, count and uniqueness**
    - **Validates: Requirements 13.10**

  - [x] 10.4 Write unit tests for prefixes and page helpers in `tests/pages.test.js`
    - Test each markdown prefix converts and strips the prefix; test `descendants` and `topLevelPages` ordering
    - _Requirements: 13.6, 13.11, 13.12_

  - [x] 10.5 Create the Workspace ("Grimoire") in `src/views/pages.js` and route it from `src/main.js`
    - List top-level pages newest first; New page creates and opens a page
    - Editor: title input (1–120 chars), icon picker, blocks as `contenteditable`; Enter at end inserts a text block and focuses it; Backspace in an empty non-only block deletes it and focuses the end of the previous block; prefix conversion on input; Move up/down buttons plus Alt+ArrowUp/Down
    - Debounce saves through `savePages` so a save happens within 1 second of the last keystroke
    - Delete page removes the page and all descendants through `withUndo`
    - Add Workspace styles to `src/style.css`
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8, 13.11, 13.12, 4.1, 4.2_

- [x] 11. Hackathon deliverables (Requirements 8–11)
  - [x] 11.1 Write steering docs in `.kiro/steering/`
    - `product.md` (purpose, audience, tone "spooky, never cruel"), `design-system.md` (colors, fonts, animation and Gentle_Mode rules, 4.5:1 contrast, 3 flashes per second, sound rules), `tech.md` (stack, file structure, pure-logic rule, test conventions)
    - _Requirements: 8.3_

  - [x] 11.2 Add agent hooks in `.kiro/hooks/` and check `.gitignore`
    - Hook that runs `npm test` on save of files in `src/` or `tests/`
    - Hook that asks Kiro to check contrast and `prefers-reduced-motion` on save of `src/style.css` or UI files
    - Hook that asks Kiro to update the README feature list on save of a `requirements.md`
    - Confirm `.gitignore` has no pattern matching `.kiro` or paths inside it
    - _Requirements: 8.1, 8.2, 8.4, 8.5, 8.6_

  - [x] 11.3 Add deployment config, icons and service worker updates
    - Create `netlify.toml` with build command `npm run build`, publish `dist`, and `Cache-Control: no-cache` for `/sw.js`
    - Add `scripts/make-icons.mjs` that writes 180, 192 and 512 px PNG icons to `public/` using Node's `zlib` (no new dependency), run it, and list the 192 and 512 icons in `public/manifest.webmanifest`
    - Add an `apple-touch-icon` link to the 180 px PNG in `index.html`
    - In `public/sw.js`, add every file in `public/audio/` and the new icons to the cache list and bump the cache name
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6_

  - [x] 11.4 Write `README.md`
    - Pitch, problem, audience, category (Costume Contest); MVP F1–F8 plus implemented refinement features; `npm install`, `npm run dev`, `npm test`, `npm run build` and the Node.js major version
    - Placeholders for live URL and YouTube video; Demo time travel instructions for hearing escalation; sound and notification limitations and calendar export note
    - "How Kiro was used" section linking to `.kiro/` specs, steering and hooks; references to `LICENSE` (MIT) and `CREDITS.md`
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.6, 9.7, 9.8_

  - [x] 11.5 Write `docs/SUBMISSION.md`
    - Devpost description, Kiro usage write-up, `[CONFIRM]` lines for MCP, Kiro powers, custom agents and Kiro CLI/Web/Crew
    - Demo video script under 3 minutes covering escalating sounds, Calendar_View, Workspace, a Mini_Game and every other P0 feature
    - Submission checklist from §13 of `haunt-me-later-mvp.md` marked done/not done; entrant-only steps (GitHub repo, Netlify deploy, YouTube upload, Devpost submit)
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6_

- [x] 12. Checkpoint - P0 complete
  - Run `npm test` (including the unchanged `tests/logic.test.js`) and `npm run build`; both must exit 0.
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 10.7, 12.2, 12.3, 12.4_

### P1 Should-have

- [x] 13. Haunted kanban Board (Requirement 15)
  - [x] 13.1 Create pure `src/board.js`
    - Export `COLUMNS`; implement `columnOf(reminder, now)`, `boardModel(reminders, now)` sorted by `dueAt` with Banished limited to the last 7 days, and `setProgress(reminders, id, progress)` changing only that reminder's `progress`
    - _Requirements: 15.1, 15.2, 15.3, 15.6, 12.1_

  - [x] 13.2 Write property test for board moves in `tests/board.test.js`
    - **Property 12: Board move preserves count and changes only one progress**
    - **Validates: Requirements 15.7**

  - [x] 13.3 Create `src/views/board.js` and route it from `src/main.js`
    - Three columns with counts; cards show ghost, title, countdown and Haunt_Level
    - HTML5 drag and drop between Summoned and Haunting calls `setProgress`; drop on Banished calls the existing Exorcise flow (Ritual_Mode and Undo_Toast included)
    - A Move to menu on every card performs the same moves for keyboard and screen reader users
    - Add Board styles to `src/style.css`
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 15.5, 15.6_

- [x] 14. Typing exorcism mini game (Requirement 21)
  - [x] 14.1 Create pure `src/games/typing.js`
    - Implement `normalizeIncantation(text)`, `typingMatches(typed, title)`, `typingSeconds(title)` as `10 + 0.5 × length`, and `correctPrefixLength(typed, title)` for highlighting
    - _Requirements: 21.1, 21.2, 12.1_

  - [x] 14.2 Write property test for incantation normalization in `tests/games.test.js`
    - **Property 19: Incantation normalization idempotence and self-match**
    - **Validates: Requirements 21.7**

  - [x] 14.3 Add the Typing_Exorcism screen and Ritual game choice
    - In `src/views/games.js`, show the title and countdown, highlight correct characters in `#7CFFB2`, win on match, on timeout offer Retry and Skip; apply Gentle_Mode doubling
    - In `src/main.js` Settings, let the user choose Banish_Game or Typing_Exorcism as `ritualGame`, and use it in the Ritual_Mode flow
    - _Requirements: 21.1, 21.3, 21.4, 21.5, 21.6, 20.8_

- [x] 15. Ambience that follows the haunting (Requirement 18)
  - [x] 15.1 Add `ambienceVolume(activeList, now, masterVolume)` to `src/sound.js`
    - `(0.10 + 0.08 × max Haunt_Level) × mv/100`, and `0.10 × mv/100` with zero active reminders
    - _Requirements: 18.1, 18.2, 12.1_

  - [x] 15.2 Write unit tests for ambience volume in `tests/sound.test.js`
    - Test the empty list, each Haunt_Level 0–3, and Master_Volume 0 and 100
    - _Requirements: 18.1, 18.2_

  - [x] 15.3 Fade ambience in `src/audio.js` and drive it from `src/main.js`
    - Fade `ambience.ogg` to the new volume over 2 seconds when the highest Haunt_Level changes; only while music is on and Gentle_Mode is off
    - _Requirements: 18.1, 18.3, 17.6_

- [x] 16. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 17. Organize the active list (Requirement 5)
  - [x] 17.1 Create pure `src/due.js` with grouping and filtering
    - Export `DUE_GROUPS`; implement `groupByDue(activeList, now)` by local date, sorted by `dueAt` in each group, and `filterReminders(list, { text, type })` with case-insensitive title/note match
    - _Requirements: 5.1, 5.3, 5.4, 12.1_

  - [x] 17.2 Write property test for due grouping in `tests/due.test.js`
    - **Property 6: Due groups partition the active list**
    - **Validates: Requirements 5.6**

  - [x] 17.3 Write property test for filtering in `tests/due.test.js`
    - **Property 7: Filtering is a subset and idempotent**
    - **Validates: Requirements 5.7**

  - [x] 17.4 Render grouped, searchable home list in `src/main.js`
    - Show Due_Group headings only when non-empty; add a search field and type filter chips; show "No ghosts match." with a Clear filters button on zero results
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

- [x] 18. Faster reminder entry (Requirement 6)
  - [x] 18.1 Add presets and custom snooze to `src/due.js`
    - Export `QUICK_PRESETS`; implement `presetTime(preset, now)` rolling to the next day when not in the future, and `customSnoozeDueAt(iso, now)` returning `{ ok:false }` for times at or before `now`
    - _Requirements: 6.2, 6.3, 6.6, 12.1_

  - [x] 18.2 Write property test for presets in `tests/due.test.js`
    - **Property 8: Quick presets are always in the future**
    - **Validates: Requirements 6.7**

  - [x] 18.3 Wire presets, `n` shortcut and Pick a time in `src/main.js`
    - Preset buttons above the due field set its local value; `n` opens Summon when no dialog is open and focus is outside text fields
    - Add Pick a time as a fourth snooze option that adds 1 to `snoozeCount`, or shows "Pick a time in the future." and leaves the reminder unchanged
    - _Requirements: 6.1, 6.2, 6.4, 6.5, 6.6_

- [x] 19. Recurring reminders (Requirement 2)
  - [x] 19.1 Create pure `src/recurrence.js`
    - Export `RECURRENCE`; implement `nextOccurrence(dueAtISO, recurrence, now)` adding whole local periods until later than `now`, clamping monthly days to the last day of the target month, keeping local hour and minute
    - Implement `spawnNext(reminder, now, id)` returning a new active reminder with `snoozeCount:0`, `notifiedStages:[]`, `progress:'todo'`, `bargained:false`
    - _Requirements: 2.2, 2.3, 2.4, 12.1_

  - [x] 19.2 Write property test for next occurrence in `tests/recurrence.test.js`
    - **Property 4: Recurrence next-occurrence invariant**
    - **Validates: Requirements 2.6**

  - [x] 19.3 Write unit tests for recurrence edge cases in `tests/recurrence.test.js`
    - Jan 31 monthly → Feb 28/29, a DST-adjacent month, and `none` returning no next occurrence
    - _Requirements: 2.3, 2.4_

  - [x] 19.4 Wire recurrence in `src/main.js`
    - Add the Recurrence select (default None) to the Summon form; on Exorcise of a recurring reminder, tombstone the completed one and add `spawnNext(...)` inside the same `withUndo` snapshot
    - Show a repeat indicator and recurrence name on recurring cards
    - _Requirements: 2.1, 2.2, 2.5, 2.7, 4.2_

- [x] 20. Checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

- [x] 21. Back up and restore data (Requirement 1)
  - [x] 21.1 Extend `src/backup.js` with validation and import
    - Implement `validateBackup(parsed)` returning `{ ok, error, value }` that checks `version` 1 or 2 and the schema of every reminder and page, treating version 1 as zero pages
    - Implement `importMerge(stored, incoming)` adding only unseen ids, and `importReplace(incoming)`
    - _Requirements: 1.2, 1.3, 1.5, 1.6, 1.9, 12.1_

  - [x] 21.2 Write property test for Replace round-trip in `tests/backup.test.js`
    - **Property 2: Backup Replace round-trip**
    - **Validates: Requirements 1.7**

  - [x] 21.3 Write property test for Merge idempotence in `tests/backup.test.js`
    - **Property 3: Backup Merge idempotence**
    - **Validates: Requirements 1.8**

  - [x] 21.4 Write unit tests for backup validation in `tests/backup.test.js`
    - Missing fields, wrong `version`, a bad page, and a version 1 file treated as zero pages
    - _Requirements: 1.3, 1.9_

  - [x] 21.5 Add Export and Import to Settings in `src/main.js`
    - Export downloads `haunt-me-later-backup-YYYY-MM-DD.json`; Import reads the file with `FileReader`, parses and validates, shows a named error on failure, and otherwise asks Merge or Replace before saving
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6_

- [x] 22. Calendar export (Requirement 3)
  - [x] 22.1 Create pure `src/ics.js`
    - Implement `icsEscape`, `icsUnescape`, `foldLine` (75 octets, CRLF + space, UTF-8 aware), `unfoldLine`, and `buildVEvent(reminder, now)` with SUMMARY, DESCRIPTION, UTC DTSTART, a VALARM at DTSTART and an RRULE for recurring reminders
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 12.1_

  - [x] 22.2 Write property test for iCalendar text in `tests/ics.test.js`
    - **Property 5: iCalendar text round-trip**
    - **Validates: Requirements 3.5**

  - [x] 22.3 Write unit tests for VEVENT output in `tests/ics.test.js`
    - Assert required lines are present for a known reminder and that a long line folds at exactly 75 octets
    - _Requirements: 3.1, 3.2, 3.4_

  - [x] 22.4 Wire Add to calendar in `src/main.js`
    - Add the action to active reminder cards that downloads the `.ics` file; add the one-line hint next to the notification status in Settings
    - _Requirements: 3.1, 3.6_

- [x] 23. Nested pages (Requirement 14)
  - [x] 23.1 Add tree operations to `src/pages.js`
    - Implement `canMovePage(pages, id, newParentId)` rejecting self and descendants, `movePage` returning the tree unchanged when rejected, and `breadcrumb(pages, id)`
    - _Requirements: 14.3, 14.4, 12.1_

  - [x] 23.2 Write property test for page tree in `tests/pages.test.js`
    - **Property 11: Page tree stays acyclic and referentially valid**
    - **Validates: Requirements 14.5**

  - [x] 23.3 Add sub-pages, tree and breadcrumb to `src/views/pages.js`
    - Add sub-page creates a child and a link in the parent; the Workspace shows an expandable tree; the editor shows a breadcrumb and a Move under control that uses `movePage`
    - _Requirements: 14.1, 14.2, 14.3, 14.4_

- [x] 24. Update `README.md` and `docs/SUBMISSION.md` for implemented P1 features
  - Add every implemented P1 feature to the README feature list and the video script; refresh the submission checklist
  - _Requirements: 9.2, 11.4, 11.5_

- [x] 25. Checkpoint - P1 complete
  - Run `npm test` and `npm run build`; both must exit 0.
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 10.7, 12.2, 12.4_

### P2 Stretch (only if time remains on December 3)

- [x] 26. Memory match mini game (Requirement 22)
  - [x] 26.1 Create pure `src/games/memory.js`
    - Implement `dealDeck(seed)` using `makeRng` to shuffle two cards per ghost type into 8 cards
    - _Requirements: 22.1, 12.1_

  - [x] 26.2 Write property test for the memory deck in `tests/games.test.js`
    - **Property 20: Memory deck is a valid permutation**
    - **Validates: Requirements 22.6**

  - [x] 26.3 Add the Memory_Game screen to `src/views/games.js`
    - Face-down cards as buttons (Tab and Enter work), matching pairs stay up, mismatches flip back after 1 second, win records turns; Skip and Gentle_Mode rules apply
    - _Requirements: 22.1, 22.2, 22.3, 22.4, 22.5, 20.8_

- [x] 27. Haunted Arcade and Ghost_Blocks (Requirement 23)
  - [x] 27.1 Add the Haunted_Arcade to Settings in `src/main.js`
    - List each implemented Mini_Game with Play and the best score or fewest turns from `bestScores`; save new bests after practice games
    - _Requirements: 23.1_

  - [x] 27.2 Add Ghost_Blocks to `src/pages.js` and `src/views/pages.js`
    - Summon as ghost on a `todo` block opens Summon with the block text and converts the block to a `ghost` block with `reminderId` after save
    - Render the linked ghost, countdown and Haunt_Level on the 30-second tick; show checked "Banished" when exorcised and "This ghost has moved on." when the reminder is gone
    - _Requirements: 23.2, 23.3, 23.4, 23.5_

  - [x] 27.3 Update `README.md` and `docs/SUBMISSION.md` for implemented P2 features
    - _Requirements: 9.2, 11.4_

- [x] 28. Final checkpoint - Ensure all tests pass
  - Run `npm test` and `npm run build`; both must exit 0.
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- P0 and P1 tasks, including property tests, are required by Requirement 12.2. Only P2 sub-tasks (marked `*`) are optional.
- Each property test maps to one numbered property in `design.md` and runs at least 100 iterations.
- Pure modules never read `Date.now()`, `Math.random()`, `localStorage`, the DOM or audio; controllers pass `now` and `seed`.
- `src/overlay.js` and `src/undo.js` are small pure helpers not named in the design's module table; they hold the logic for Requirements 19 and 4 so Property 17 and the undo behavior are testable.
- Checkpoints separate priority tiers so a complete P0 entry exists before P1 work starts.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "2.1", "3.1", "4.1"] },
    { "id": 1, "tasks": ["1.2", "2.2", "3.2", "4.2", "2.4", "2.5"] },
    { "id": 2, "tasks": ["1.3", "2.3", "1.4"] },
    { "id": 3, "tasks": ["2.6"] },
    { "id": 4, "tasks": ["3.3"] },
    { "id": 5, "tasks": ["4.3"] },
    { "id": 6, "tasks": ["4.4"] },
    { "id": 7, "tasks": ["5"] },
    { "id": 8, "tasks": ["6.1", "7.1", "8.1"] },
    { "id": 9, "tasks": ["6.2", "7.2", "8.2", "8.3"] },
    { "id": 10, "tasks": ["6.3", "7.3"] },
    { "id": 11, "tasks": ["7.4", "7.5"] },
    { "id": 12, "tasks": ["8.4"] },
    { "id": 13, "tasks": ["9"] },
    { "id": 14, "tasks": ["10.1", "11.1", "11.2", "11.3"] },
    { "id": 15, "tasks": ["10.2", "11.4", "11.5"] },
    { "id": 16, "tasks": ["10.3"] },
    { "id": 17, "tasks": ["10.4", "10.5"] },
    { "id": 18, "tasks": ["12"] },
    { "id": 19, "tasks": ["13.1", "14.1", "15.1"] },
    { "id": 20, "tasks": ["13.2", "14.2", "15.2"] },
    { "id": 21, "tasks": ["13.3"] },
    { "id": 22, "tasks": ["14.3"] },
    { "id": 23, "tasks": ["15.3"] },
    { "id": 24, "tasks": ["16"] },
    { "id": 25, "tasks": ["17.1", "19.1"] },
    { "id": 26, "tasks": ["17.2", "19.2", "18.1"] },
    { "id": 27, "tasks": ["17.3", "19.3"] },
    { "id": 28, "tasks": ["18.2", "17.4"] },
    { "id": 29, "tasks": ["18.3"] },
    { "id": 30, "tasks": ["19.4"] },
    { "id": 31, "tasks": ["20"] },
    { "id": 32, "tasks": ["21.1", "22.1", "23.1"] },
    { "id": 33, "tasks": ["21.2", "22.2", "23.2"] },
    { "id": 34, "tasks": ["21.3", "22.3", "23.3"] },
    { "id": 35, "tasks": ["21.4", "21.5"] },
    { "id": 36, "tasks": ["22.4"] },
    { "id": 37, "tasks": ["24"] },
    { "id": 38, "tasks": ["25"] },
    { "id": 39, "tasks": ["26.1"] },
    { "id": 40, "tasks": ["26.2", "26.3"] },
    { "id": 41, "tasks": ["27.1", "27.2"] },
    { "id": 42, "tasks": ["27.3"] },
    { "id": 43, "tasks": ["28"] }
  ]
}
```
