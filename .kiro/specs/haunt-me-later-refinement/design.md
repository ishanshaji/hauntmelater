# Design Document

## Overview

This refinement extends the existing Haunt Me Later MVP (a Vite + vanilla JavaScript PWA) without rewriting it. The MVP already ships a working home view, graveyard, settings, summon form, overdue overlay, service worker, and a pure `src/logic.js` covered by fast-check tests in `tests/logic.test.js`. The design keeps that architecture and adds new **pure logic modules** (for recurrence, backup, iCalendar, blocks/pages, board, calendar grid, sound planning, and mini games) plus **thin view/controller modules** that render HTML and wire DOM events, mirroring the style of `src/main.js`.

The guiding rules, taken from the current code and `rules.txt`, are:

- **Local-first, no accounts, no sync.** Everything persists in `localStorage` under `hml.*` keys.
- **Pure logic is testable logic.** Any function that computes a result (not a side effect) takes `now` and any random `seed` as parameters and lives in a DOM-free, storage-free, clock-free module so it can be property-tested with fast-check (Requirement 12.1).
- **Spooky, never cruel.** Gentle mode and `prefers-reduced-motion` must remain fully supported (Requirement 24.6).
- **Ship by priority.** P0 first, then P1 in the listed order, then P2 only if time remains.

This document addresses every requirement in `requirements.md`. Correctness properties below map one-to-one to the property acceptance criteria enumerated in Requirement 12.2.

### Key design decisions (and their rationale)

- **Many small pure modules over one growing `logic.js`.** `logic.js` stays as-is for backward compatibility; new domains get their own files (`recurrence.js`, `backup.js`, `ics.js`, `pages.js`, `calendar.js`, `board.js`, `due.js`, `sound.js`, `games/*.js`). This keeps each file readable before the deadline and lets tests import exactly what they exercise.
- **View modules return HTML strings, controllers mutate state and re-render.** This matches the existing `render()` / event-delegation pattern in `main.js` rather than introducing a framework, which would be a rewrite we cannot afford before Dec 4.
- **A hash router replaces the `view` variable** so new views (Calendar, Board, Pages) are deep-linkable (Requirement 24.3) while the existing three tabs keep working.
- **One settings object grows new fields** (`masterVolume`, `ritualMode`, `ritualGame`, `showBanished`, best scores) with defaults, so old stored settings keep loading via the existing spread-over-defaults merge.
- **Store migration runs once on load** and is itself a pure transform (`migrate(raw)`), so Requirement 7's invariants are property-testable.

### Assumptions (reasonable calls made because requirements are approved)

- Pages persist under a new key `hml.pages.v1`; settings stay under `hml.settings.v1`; reminders stay under `hml.reminders.v1`.
- Mini game timing (800 ms spawns, 1 s flip-back) lives in the view layer; the *pure* parts (spawn sequence from seed, scoring, deck permutation, win thresholds, typing normalization) live in `games/` modules and are the only parts property-tested.
- "Demo time travel" (the existing `timeOffset`) is reused as the mechanism judges use to hear escalating sound cues (Requirement 9.5).

## Architecture

```mermaid
graph TD
  subgraph Pure["Pure logic (no DOM / storage / clock / audio)"]
    logic[logic.js]
    due[due.js]
    recur[recurrence.js]
    backup[backup.js]
    ics[ics.js]
    pages[pages.js]
    board[board.js]
    cal[calendar.js]
    sound[sound.js plan]
    games[games/banish.js, typing.js, memory.js, rng.js]
  end
  subgraph Store["Persistence"]
    store[store.js + migrate]
  end
  subgraph Views["Views / controllers (DOM)"]
    router[router.js]
    main[main.js]
    homeV[views/home.js]
    calV[views/calendar.js]
    boardV[views/board.js]
    pagesV[views/pages.js]
    gamesV[views/games.js]
    settingsV[views/settings.js]
  end
  subgraph IO["Effects"]
    audioEng[audio.js engine]
    notif[notify.js]
    sw[public/sw.js]
  end
  router --> main
  main --> homeV & calV & boardV & pagesV & settingsV & gamesV
  homeV --> due & logic
  calV --> cal & logic
  boardV --> board & logic
  pagesV --> pages
  gamesV --> games
  main --> store
  store --> backup
  main --> audioEng
  audioEng --> sound
  main --> notif
  main -. serialize .-> ics
  recur --> logic
```

Data flows one way: controllers read state, call pure functions to compute the next state or a derived view model, write through the Store, and re-render. Effects (audio, notifications, downloads, service worker) are isolated at the edges so the core stays pure.

### Module layout

| File | Kind | Responsibility | Requirements |
|---|---|---|---|
| `src/logic.js` | pure (existing) | time stage, haunt level, snooze, exorcise, validate, countdown | baseline |
| `src/recurrence.js` | pure (new) | next occurrence, recurrence options, spawn next reminder | 2 |
| `src/due.js` | pure (new) | Due_Group bucketing, search/type filtering, quick-due presets | 5, 6 |
| `src/backup.js` | pure (new) | build/validate/merge/replace Backup_File, schema checks | 1 |
| `src/ics.js` | pure (new) | iCalendar escape/unescape, line folding, VEVENT build | 3 |
| `src/pages.js` | pure (new) | block insert/delete/move, markdown prefix convert, page tree ops | 13, 14 |
| `src/board.js` | pure (new) | column assignment, move Progress, banished window, sort | 15 |
| `src/calendar.js` | pure (new) | month/week grid build, day bucketing, cell overflow | 16 |
| `src/sound.js` | pure (new) | Sound_Cue planning, volume formula, ambience volume, per-stage dedupe | 17, 18 |
| `src/games/rng.js` | pure (new) | Seeded_RNG | 20, 22 |
| `src/games/banish.js` | pure (new) | spawn sequence, scoring, win threshold | 20 |
| `src/games/typing.js` | pure (new) | incantation normalize + match, countdown length | 21 |
| `src/games/memory.js` | pure (new) | deck deal/permutation | 22 |
| `src/store.js` | storage (extend) | add pages + settings fields, `migrate()`, corrupt-key fallback, write-failure signal | 1, 7 |
| `src/router.js` | DOM (new) | hash ↔ view, default view on load | 24 |
| `src/audio.js` | effect (extend) | engine that plays a planned Sound_Cue, master volume, unlock, ambience fade | 17, 18 |
| `src/notify.js` | effect (new) | System_Notification show + click focus | 17.9 |
| `src/views/*.js` | DOM (new) | render + events per view | 13–24 |
| `src/main.js` | DOM (extend) | boot, shared state, event delegation, undo toast, tick | all |

## Components and Interfaces

### Store and migration (`store.js`)

```js
// new/changed keys
const KEY = 'hml.reminders.v1';
const PAGES = 'hml.pages.v1';
const SETTINGS = 'hml.settings.v1';

export const defaultSettings = {
  gentleMode:false, soundOn:true, musicOn:true, onboarded:false,
  masterVolume:70, ritualMode:false, ritualGame:'banish',
  showBanished:false, bestScores:{ banish:0, typing:0, memory:null },
};

// Pure, exported for tests: raw localStorage value -> clean reminder list
export function migrate(raw) // Req 7.1–7.3, 7.7
// returns { list, corrupt } where corrupt is the raw string to park, or null

export function loadReminders()      // applies migrate, parks corrupt under hml.reminders.corrupt (7.4)
export function loadPages()          // parks corrupt under hml.pages.corrupt (7.5)
export function savePages(list)      // write to hml.pages.v1
export function saveReminders(list)  // returns true on success, false if write threw (7.6)
```

`migrate` fills missing `recurrence:'none'`, `progress:'todo'` (active only), `bargained:false`, and leaves every MVP field untouched. `saveReminders` returns a boolean so `main.js` can show the "Couldn't save. Export a backup now." banner with an Export button.

### Recurrence (`recurrence.js`) — Requirement 2

```js
export const RECURRENCE = ['none','daily','weekly','monthly'];
export function nextOccurrence(dueAtISO, recurrence, now) // adds whole periods until > now (2.3, 2.4)
export function spawnNext(reminder, now, id)              // new active reminder, snoozeCount 0, [] stages (2.2)
```

Monthly uses a clamp to the last valid day of the target month (2.4). The local hour and minute of the original `dueAt` are preserved (2.6).

### Due grouping, filter, presets (`due.js`) — Requirements 5, 6

```js
export const DUE_GROUPS = ['Overdue','Today','Tomorrow','This week','Later'];
export function groupByDue(activeList, now)   // { Overdue:[...], Today:[...], ... } sorted by dueAt (5.1, 5.6)
export function filterReminders(list, { text, type }) // case-insensitive subset (5.3, 5.4, 5.7)
export const QUICK_PRESETS = ['in1h','tonight8','tomorrow9','nextMon9'];
export function presetTime(preset, now)       // always > now, rolling to next day if needed (6.3, 6.7)
export function customSnoozeDueAt(iso, now)   // throws/flags if <= now (6.6)
```

### Backup (`backup.js`) — Requirement 1

```js
export function buildBackup(reminders, pages, settings, now) // {version:2, exportedAt, reminders, pages, settings} (1.1)
export function validateBackup(parsed)   // {ok, error, value} — schema check every reminder & page (1.2, 1.3)
export function importMerge(stored, incoming) // add only unseen ids (1.5, 1.8)
export function importReplace(incoming)       // returns incoming wholesale (1.6, 1.7)
// version 1 files are treated as { pages: [] } (1.9)
```

The controller handles the file `download`/`FileReader` and the Merge/Replace prompt (1.4). `buildBackup` names the file `haunt-me-later-backup-YYYY-MM-DD.json` via the controller.

### iCalendar (`ics.js`) — Requirement 3

```js
export function icsEscape(text)    // \\ , ; and newline per RFC 5545 §3.3.11 (3.3)
export function icsUnescape(text)  // inverse (3.5)
export function foldLine(line)     // 75-octet folding, CRLF + space (3.4)
export function unfoldLine(text)   // inverse
export function buildVEvent(reminder, now) // SUMMARY/DESCRIPTION/DTSTART(UTC)/VALARM + RRULE (3.1, 3.2)
```

### Pages and blocks (`pages.js`) — Requirements 13, 14

```js
export const BLOCK_KINDS = ['heading1','heading2','text','todo','divider','ghost'];
export const PAGE_ICONS = ['👻','🎃','🕸️','🦇','💀','🕯️','⚰️','🔮'];
export function newPage(now, id, parentId=null)          // "Untitled grimoire" + one text block (13.1)
export function insertBlockAfter(blocks, index, block)   // (13.4, 13.9)
export function deleteBlock(blocks, id)                   // (13.5, 13.9)
export function moveBlock(blocks, id, dir)               // up/down, length & ids preserved (13.7, 13.10)
export function convertPrefix(block)                     // '# ' etc -> heading/todo/divider (13.6)
export function topLevelPages(pages)                     // sorted updatedAt desc (13.11)
export function descendants(pages, id)                   // for delete cascade (13.12)
export function canMovePage(pages, id, newParentId)      // rejects cycles (14.4, 14.5)
export function movePage(pages, id, newParentId)         // no-op if !canMovePage
export function breadcrumb(pages, id)                    // root..page (14.3)
```

### Board (`board.js`) — Requirement 15

```js
export const COLUMNS = ['Summoned','Haunting','Banished'];
export function columnOf(reminder, now)       // progress todo->Summoned, doing->Haunting, done<7d->Banished
export function boardModel(reminders, now)    // {Summoned:[...], Haunting:[...], Banished:[...]} sorted dueAt (15.6)
export function setProgress(reminders, id, progress) // only that reminder's progress changes (15.7)
```

Dropping on Banished calls the existing exorcise flow in `main.js` (15.4), including Ritual_Mode and the Undo_Toast.

### Calendar (`calendar.js`) — Requirement 16

```js
export function monthGrid(year, month)   // 42 local dates, Monday first (16.1, 16.8)
export function weekGrid(dateInWeek)     // 7 local dates, Monday first
export function bucketByDay(reminders, grid, now) // date-string -> reminders, overflow handled by view (16.9)
export function newReminderTimeFor(dayDate, now)  // 09:00 or next whole hour (16.4)
```

### Sound planning (`sound.js`) — Requirements 17, 18

```js
export const STAGE_CLIPS = { 1:['hit-high'], 2:['ghost-moan'], 3:['hit-bassy','ghost-moan'] }; // 17.1–17.3
export function planCue(reminder, now, { gentle, masterVolume }) // {clips, volume} | null (17.4, 17.6, 17.10)
export function cueVolume(stage, hauntLevel, masterVolume)       // base*(0.5+0.5*lvl/3)*mv/100, clamped 0..1 (17.4, 17.10)
export function pendingSoundStages(reminder, now)               // at most one per stage (17.11)
export function ambienceVolume(activeList, now, masterVolume)   // (0.10+0.08*maxLevel)*mv/100 (18.1, 18.2)
```

The `audio.js` engine consumes `planCue` output: it resolves clip names to the files in `public/audio/`, scales by the returned volume, handles Audio_Unlock (plays the most recent pending cue on first gesture, 17.8), and fades ambience over 2 s (18.3). Gentle mode swaps any cue for one soft synthesized chime at 30% master volume and stops ambience (17.6).

### Mini games (`games/`) — Requirements 20, 21, 22

```js
// rng.js
export function makeRng(seed)  // deterministic; rng.int(maxExclusive), rng.next()
// banish.js
export function spawnSequence(seed, count)      // array of cell indices 0..8 (20.1, 20.9)
export function banishScore(hits, misses)       // max(0, hits*100 - misses*25) (20.4, 20.9)
export function banishWin(hits, hauntLevel)     // hits >= 5 + 2*level (practice: >=5) (20.4)
// typing.js
export function normalizeIncantation(text)      // lower, trim, collapse whitespace (21.2, 21.7)
export function typingMatches(typed, title)      // normalize equality (21.3, 21.7)
export function typingSeconds(title)             // 10 + 0.5*length (21.1)
// memory.js
export function dealDeck(seed)                   // permutation, each ghost type twice (22.1, 22.6)
```

Ritual_Mode (20.5) and Bargain (20.6, 20.7) are orchestrated in `main.js`/`views/games.js`; only the scoring/sequence/normalize/deck pieces are pure and property-tested.

### Router (`router.js`) — Requirement 24

```js
export const VIEWS = ['home','calendar','board','pages','graveyard','settings'];
export function viewFromHash(hash)   // '#/calendar' -> 'calendar', default 'home' (24.3)
export function hashFor(view)        // 'calendar' -> '#/calendar'
```

`main.js` listens to `hashchange`, keeps the existing `view` variable in sync, and the Navigation_Bar omits any unimplemented view (24.1). CSS adds a bottom bar under 600px (24.2) and fluid layout from 360px up (24.4).

### Notifications (`notify.js`) — Requirement 17.9

Wraps the existing `showNotification` logic, tags by reminder `id`, and registers a service-worker `notificationclick` handler that focuses the window and opens the reminder.

## Data Models

### Reminder (existing + new optional fields)

```js
{
  id, title, note, type,            // existing
  dueAt, createdAt, snoozeCount,    // existing
  status, completedAt, notifiedStages, // existing
  recurrence: 'none'|'daily'|'weekly'|'monthly', // new (default 'none')
  progress: 'todo'|'doing',          // new, active reminders (default 'todo')
  bargained: false,                  // new (default false)
}
```

### Page and Block — Requirement 13, 14

```js
Page  = { id, title, icon, parentId, createdAt, updatedAt, blocks: [Block] }
Block = { id, kind, text, checked?, reminderId? }  // kind in BLOCK_KINDS
```

### Backup_File — Requirement 1

```js
{ version: 2, exportedAt: ISOString, reminders: [Reminder], pages: [Page], settings: {...} }
// version 1 files: no `pages` key -> treated as zero pages (1.9)
```

### Settings (extended)

```js
{ gentleMode, soundOn, musicOn, onboarded,
  masterVolume:70, ritualMode:false, ritualGame:'banish'|'typing',
  showBanished:false, bestScores:{ banish, typing, memory } }
```

### Sound_Cue

```js
{ clips: ['hit-bassy','ghost-moan'], volume: 0..1 }
```

### localStorage keys

| Key | Holds |
|---|---|
| `hml.reminders.v1` | reminder array |
| `hml.pages.v1` | page array |
| `hml.settings.v1` | settings object |
| `hml.reminders.corrupt` | parked raw value when reminders unreadable (7.4) |
| `hml.pages.corrupt` | parked raw value when pages unreadable (7.5) |

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Each property below corresponds to a property acceptance criterion listed in Requirement 12.2. After reflection, every property validates a distinct guarantee (migration, backup round-trip, backup idempotence, recurrence, iCalendar round-trip, due partition, filtering, presets, block round-trip, block-move invariant, tree acyclicity, board move, calendar grid, calendar bucketing, sound volume, sound dedupe, overlay no-op, game scoring/determinism, typing normalization, memory deck). None subsumes another, so all are kept and each becomes exactly one fast-check test.

### Property 1: Migration preserves existing fields

*For all* reminder lists valid under the MVP schema, loading them through `migrate` SHALL leave every original field value unchanged and only add the new fields with their defaults.

**Validates: Requirements 7.7**

### Property 2: Backup Replace round-trip

*For all* valid lists of reminders, pages and settings, `importReplace(buildBackup(reminders, pages, settings, now))` SHALL produce reminders, pages and settings equal to the originals.

**Validates: Requirements 1.7**

### Property 3: Backup Merge idempotence

*For all* stored and incoming reminder/page sets, importing the same backup twice with Merge SHALL produce the same stored data as importing it once.

**Validates: Requirements 1.8**

### Property 4: Recurrence next-occurrence invariant

*For all* recurring reminders and current times, the next occurrence's `dueAt` SHALL be strictly later than the current time and SHALL keep the original local hour and minute.

**Validates: Requirements 2.6**

### Property 5: iCalendar text round-trip

*For all* reminder titles and notes, unescaping and unfolding the escaped-and-folded SUMMARY/DESCRIPTION value SHALL return the original text.

**Validates: Requirements 3.5**

### Property 6: Due groups partition the active list

*For all* lists of active reminders and current times, the Due_Groups together SHALL contain every active reminder exactly once (no loss, no duplication).

**Validates: Requirements 5.6**

### Property 7: Filtering is a subset and idempotent

*For all* lists of active reminders and filters, the filtered list SHALL be a subset of the unfiltered list, and applying the same filter twice SHALL equal applying it once.

**Validates: Requirements 5.7**

### Property 8: Quick presets are always in the future

*For all* quick-due presets and current times, the computed preset time SHALL be strictly later than the current time.

**Validates: Requirements 6.7**

### Property 9: Block insert/delete round-trip

*For all* block lists and valid positions, inserting a block and then deleting that same block SHALL return a block list equal to the original.

**Validates: Requirements 13.9**

### Property 10: Block move preserves ids, count and uniqueness

*For all* block lists and move operations, the block list after a move SHALL contain the same block ids with no duplicates and the same length as before the move.

**Validates: Requirements 13.10**

### Property 11: Page tree stays acyclic and referentially valid

*For all* page trees and sequences of accepted moves, the page tree SHALL stay acyclic and every `parentId` SHALL reference an existing page or be `null`.

**Validates: Requirements 14.5**

### Property 12: Board move preserves count and changes only one progress

*For all* reminder lists and board moves between Summoned and Haunting, the number of active reminders SHALL stay unchanged and only the moved reminder's `progress` SHALL change.

**Validates: Requirements 15.7**

### Property 13: Month grid shape invariant

*For all* months, the month grid SHALL contain 42 consecutive local dates starting on a Monday and SHALL include every date of the selected month.

**Validates: Requirements 16.8**

### Property 14: Calendar bucketing places each reminder once

*For all* reminder lists and months, bucketing reminders into day cells SHALL place every reminder whose local due date falls inside the grid in exactly one day cell.

**Validates: Requirements 16.9**

### Property 15: Sound cue volume is bounded and monotonic in haunt level

*For all* reminders, time stages, haunt levels and master-volume values, the planned Sound_Cue volume SHALL lie between 0 and 1 and SHALL not decrease when the haunt level increases.

**Validates: Requirements 17.10**

### Property 16: At most one sound cue per time stage

*For all* reminders and sequences of increasing current times with the same `dueAt`, the logic SHALL plan at most one Sound_Cue per time stage.

**Validates: Requirements 17.11**

### Property 17: Hiding the overlay is a no-op on the reminder

*For all* reminders and hide actions, hiding the overlay SHALL leave the reminder object equal to the reminder before the hide action.

**Validates: Requirements 19.5**

### Property 18: Banish scoring and spawn determinism

*For all* hit and miss counts, the score SHALL be at least 0 and adding one hit SHALL increase the score by 100; and *for all* seeds, the same seed SHALL produce the same spawn sequence with every cell index between 0 and 8.

**Validates: Requirements 20.9**

### Property 19: Incantation normalization idempotence and self-match

*For all* strings, normalizing twice SHALL equal normalizing once, and *for all* titles, every title SHALL match itself.

**Validates: Requirements 21.7**

### Property 20: Memory deck is a valid permutation

*For all* seeds, the dealt deck SHALL be a permutation containing each ghost type exactly twice.

**Validates: Requirements 22.6**

## Error Handling

- **Corrupt stored data (7.4, 7.5).** On load, if the reminders or pages value is not a JSON array of objects, the Store parks the raw string under `hml.reminders.corrupt` / `hml.pages.corrupt` and starts empty, so one bad write never wipes everything silently.
- **Failed writes (7.6).** `saveReminders`/`savePages` catch the exception and return `false`; `main.js` shows "Couldn't save. Export a backup now." with an Export button.
- **Invalid import files (1.3).** `validateBackup` returns `{ ok:false, error }` for non-JSON, wrong version, or schema failures; the controller shows the named error and leaves stored data untouched. Only a fully valid file reaches the Merge/Replace prompt.
- **Past custom snooze / preset (6.6, 6.3).** `customSnoozeDueAt` flags times `<= now` so the controller shows "Pick a time in the future." and keeps the reminder unchanged; presets roll forward a day instead of erroring.
- **Rejected page moves (14.4).** `canMovePage` returns `false` for cycles; `movePage` then returns the tree unchanged.
- **Audio blocked before unlock (17.8).** Cues due before Audio_Unlock are queued; the "Tap anywhere to let the ghosts speak" banner appears and the most recent still-valid cue plays on first gesture.
- **Missing/absent notifications permission (17.9).** If permission is not granted, the app falls back to in-app sound and visuals only; no throw.
- **Lost Ghost_Block target (23.5).** A Ghost_Block whose reminder no longer exists renders as plain text "This ghost has moved on."

## Testing Strategy

The project already uses **Vitest** with **fast-check** (see `tests/logic.test.js` and `package.json`). This refinement keeps that stack and the existing pure-logic rule: every computed result takes `now` and any `seed` as parameters so it can be tested without DOM, storage, audio or real clocks (Requirement 12.1).

### Property-based tests (fast-check)

PBT **is appropriate** here because the core domains are pure functions over large input spaces: recurrence math, backup serialization, iCalendar text encoding, list partitioning/filtering, block and tree transforms, calendar grid math, volume formulas, and game scoring/permutations. These are exactly the round-trip, invariant, idempotence, metamorphic and model-based patterns PBT handles well.

- One fast-check property test per property in Requirements **7.7, 13.9, 13.10, 14.5, 16.8, 16.9, 17.10, 17.11, 19.5, 20.9** (always-built P0 logic) and per property in each implemented P1/P2 requirement: **1.7, 1.8, 2.6, 3.5, 5.6, 5.7, 6.7, 15.7, 21.7, 22.6** (Requirement 12.2). The twenty properties above map one-to-one to these tests.
- Each property test runs a **minimum of 100 iterations** (fast-check default `numRuns` ≥ 100).
- Each test is tagged with a comment referencing its design property, in the format:
  `// Feature: haunt-me-later-refinement, Property {number}: {property_text}`
- Tests live in `tests/` (e.g. `tests/recurrence.test.js`, `tests/backup.test.js`, `tests/ics.test.js`, `tests/pages.test.js`, `tests/calendar.test.js`, `tests/sound.test.js`, `tests/games.test.js`, `tests/due.test.js`, `tests/board.test.js`, `tests/store.test.js`), each importing only the pure module under test.

### Unit and example tests

Used for concrete behavior and boundaries that are not universal properties:

- Recurrence edge cases: Jan 31 → Feb (clamp to last day), DST-adjacent months, `none` returns no next occurrence.
- Backup validation: missing fields, wrong `version`, version-1 file treated as zero pages (1.9).
- iCalendar: a known VEVENT string snapshot (SUMMARY/DTSTART/VALARM/RRULE present), folding at exactly 75 octets.
- Due grouping boundaries: midnight, "tomorrow", end of "this week".
- Block markdown prefixes: `# `, `## `, `[] `, `---` each convert and strip the prefix (13.6).
- Calendar `newReminderTimeFor`: 09:00 vs next-whole-hour when 09:00 already passed (16.4).

### Integration / smoke tests (not PBT)

- **Build succeeds** (`npm run build` exits 0) and **tests pass** (`npm test` exits 0) — Requirements 10.7, 12.4. These are one-shot checks; 100 iterations add nothing.
- Service-worker cache list includes every file in `public/audio/` (10.6) and uses a new cache name when the list changes (10.5) — verified by inspecting `public/sw.js`.
- Notification display and click-to-focus (17.9), drag-and-drop board moves (15.3), and view rendering are verified manually / with example-based DOM checks, since they test browser and external behavior rather than input-varying logic.

### Non-logic deliverables (checklist-verified, not automated)

Requirements 8–11 (the `.kiro` directory, README, `netlify.toml`, PNG icons, `docs/SUBMISSION.md`) are verified against the submission checklist in `docs/SUBMISSION.md` (Requirement 11.5) rather than by automated tests.

### Build order (by priority)

Following the requirements' suggested order, build and test in this sequence, writing the property test alongside each module:

1. **P0:** 7 (store/migrate) → 17 (sound) → 19 (overlay hide) → 4 (undo) → 24 (router/nav) → 16 (calendar) → 20 (banish game) → 13 (pages/blocks) → 12 (tests, ongoing) → 8–11 (deliverables: `.kiro` steering + hooks, README, `netlify.toml` + icons, `docs/SUBMISSION.md`).
2. **P1 (in listed order):** 15 (board) → 21 (typing game) → 18 (ambience) → 5 (organize list) → 6 (fast entry) → 2 (recurrence) → 1 (backup) → 3 (ics) → 14 (nested pages).
3. **P2 (only if time remains Dec 3):** 22 (memory game) → 23 (arcade + ghost blocks).
