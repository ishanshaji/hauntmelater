# Requirements Document

## Introduction

Haunt Me Later is a Vite + vanilla JavaScript PWA for the Kiroween 2026 hackathon (Costume Contest category). Every reminder is a ghost that escalates (Calm → Restless → Furious → Overdue) as its deadline nears and grows angrier each time it is snoozed. The MVP features F1–F8 from `haunt-me-later-mvp.md` are implemented in `src/` and covered by unit and property tests in `tests/logic.test.js`.

This refinement has three goals:

1. **Make the app useful day to day.** The MVP has gaps that stop people from relying on it: data lives only in one browser's `localStorage` with no backup, notifications fire only while the app is open, repeating chores (medicine, rent) must be re-entered every time, a mistaken Exorcise cannot be undone, and a long list has no grouping or search. Requirements 1–7 close these gaps while keeping the spooky theme.
2. **Grow the app into a haunted workspace.** Requirements 13–24 add a Notion-style area of pages and blocks, a kanban Board, a Calendar view, notifications that actually play themed sound, and short mini games tied to reminders. Everything stays local-first in `localStorage`, with no accounts or sync.
3. **Finish the hackathon submission requirements** from `rules.txt` that the repository does not yet meet (Requirements 8–12): the `/.kiro` directory (specs, steering, hooks), a README with setup instructions and the Kiro usage write-up, deployment configuration, installable app icons, and submission materials.

### Priorities and deadline

Today is November 30, 2026. The submission deadline is December 4, 2026, 2:00 pm PT, so the requirements are ranked so that a complete entry ships even if lower tiers are cut. Each requirement carries one priority label:

| Label | Meaning | Requirements |
|---|---|---|
| **P0 Must-have** | Ship before submitting. Without these the entry is incomplete or disqualified. | 4, 7, 8, 9, 10, 11, 12, 13, 16, 17, 19, 20, 24 |
| **P1 Should-have** | Build after every P0 requirement passes, in the listed order. | 15, 21, 18, 5, 6, 2, 1, 3, 14 |
| **P2 Stretch** | Build only if time remains on December 3. | 22, 23 |

Suggested order: 7 → 17 → 19 → 4 → 24 → 16 → 20 → 13 → 12 (tests alongside each) → 8–11 → P1 list.

### Judgement calls

- **Overdue overlay "Hide for now" (Requirement 19).** The MVP says the overlay stays "until you act". A full-screen block now stops users from reaching the Calendar, Pages and Board views, so the overlay gains a "Hide for 5 minutes" button. Hiding changes neither `dueAt` nor `snoozeCount`, the card stays Overdue, and the overlay returns after 5 minutes, so the ghost still nags.
- **Sound in Gentle_Mode (Requirement 17).** MVP F7 says Gentle_Mode removes sound. A reminder app that is silent stops being a reminder app, so Gentle_Mode now swaps the horror clips for one soft synthesized chime instead of muting everything. The existing Sound toggle still mutes everything.
- **Calendar rescheduling (Requirement 16).** Moving a Reminder to another day in the Calendar_View counts as an edit, not a snooze, matching the existing edit form. Snoozing stays the only action that adds anger.
- **System notification sound.** Browsers let the operating system choose the sound of a system notification, and nothing plays while the App is closed. The README and Submission_Doc state this limitation; calendar export (Requirement 3) covers alerts while the App is closed.

Out of scope: accounts, cross-device sync, server-side Web Push, real-time collaboration, AI-generated messages and text-to-speech (stretch goals in §9 of the MVP plan).

## Glossary

- **App**: The Haunt Me Later browser application (source in `src/`, served by Vite).
- **Logic_Module**: The pure functions in `src/logic.js` and any new pure modules in `src/` (for example `src/blocks.js`, `src/calendar.js`, `src/games.js`), with no DOM, storage, audio or clock access.
- **Store**: The persistence module in `src/store.js` that reads and writes `localStorage`.
- **Reminder**: A stored task object with `id`, `title`, `note`, `type`, `dueAt`, `createdAt`, `snoozeCount`, `status`, `completedAt` and `notifiedStages`, plus the new optional fields `recurrence`, `progress` and `bargained`.
- **Ghost**: The visual representation of an active Reminder.
- **Active_Reminder**: A Reminder whose `status` is `active`.
- **Tombstone**: The Graveyard representation of a Reminder whose `status` is `done`.
- **Time_Stage**: The value of `timeStage(dueAt, now)` in `src/logic.js`: 0 Calm, 1 Restless, 2 Furious, 3 Overdue.
- **Haunt_Level**: `min(3, timeStage(dueAt, now) + snoozeCount)`, as defined in `src/logic.js`.
- **Exorcise**: The action that marks a Reminder as done.
- **Recurrence**: An optional repeat rule on a Reminder, one of `none`, `daily`, `weekly` or `monthly`.
- **Progress**: An optional field on an Active_Reminder, one of `todo` or `doing`, used by the Board.
- **Backup_File**: A JSON file produced by the Exporter that contains a format version, an export timestamp, all Reminders, all Pages and the settings.
- **Exporter**: The App component that serializes Reminders, Pages and settings into a Backup_File.
- **Importer**: The App component that parses a Backup_File and validates the contents before loading them.
- **Calendar_Exporter**: The App component that produces an iCalendar (RFC 5545) `.ics` file for a Reminder.
- **Undo_Toast**: A temporary on-screen message with an Undo button shown after a destructive action.
- **Due_Group**: One of the home list sections: Overdue, Today, Tomorrow, This week, Later.
- **Quick_Due_Preset**: A one-tap due time option in the Summon form (In 1 hour, Tonight 8 pm, Tomorrow 9 am, Next Monday 9 am).
- **Gentle_Mode**: The existing accessibility setting that removes flicker and jump scares and, under this refinement, replaces horror sounds with a soft chime.
- **Navigation_Bar**: The App's main view switcher with the entries Home, Calendar, Board, Pages, Graveyard and Settings.
- **Workspace**: The App area that lists, creates and edits Pages (the haunted Notion-style area, shown as "Grimoire" in the interface).
- **Page**: A stored object with `id`, `title`, `icon`, `parentId` (a Page `id` or `null`), `createdAt`, `updatedAt` and an ordered list of Blocks.
- **Block**: One content item inside a Page with `id`, `kind` and `text`, plus `checked` for to-do Blocks and `reminderId` for Ghost_Blocks. `kind` is one of `heading1`, `heading2`, `text`, `todo`, `divider` or `ghost`.
- **Ghost_Block**: A Block of kind `ghost` that links to a Reminder by `reminderId` and shows that Reminder's live Haunt_Level.
- **Page_Tree**: The parent–child structure formed by the `parentId` fields of all Pages.
- **Board**: The kanban view of Reminders with the Board_Columns Summoned, Haunting and Banished.
- **Board_Column**: One Board lane. Summoned holds Active_Reminders with Progress `todo`, Haunting holds Active_Reminders with Progress `doing`, and Banished holds Reminders completed in the last 7 days.
- **Calendar_View**: The App view that shows Reminders on a month grid or a week grid by local date of `dueAt`.
- **Day_Cell**: One day in the Calendar_View grid.
- **Sound_Engine**: The App component in `src/audio.js` that plays clips from `public/audio/` (`ghost-moan.mp3`, `hit-bassy.mp3`, `hit-high.mp3`, `ambience.ogg`) and synthesized tones.
- **Sound_Cue**: A planned sound described by a list of clip names and a volume between 0 and 1, produced by the Logic_Module for a Reminder event.
- **Master_Volume**: A setting from 0 to 100 in steps of 10 that scales every Sound_Cue, default 70.
- **Audio_Unlock**: The first user gesture (pointer down or key down) after page load, after which browsers allow audio playback.
- **System_Notification**: A notification shown through the browser Notification API or the service worker `showNotification` method.
- **Mini_Game**: A short spooky game launched from a Reminder action or from the Haunted_Arcade.
- **Banish_Game**: The Mini_Game in which Ghosts appear one at a time in a 3×3 grid and the player banishes each one by tapping the Ghost or pressing the matching number key 1–9.
- **Typing_Exorcism**: The Mini_Game in which the player types the Reminder title as an incantation before a time limit.
- **Memory_Game**: The Mini_Game in which the player matches 4 pairs of face-down ghost type cards.
- **Seeded_RNG**: A deterministic pseudo-random number generator that takes a numeric seed, used by every Mini_Game so that results are reproducible in tests.
- **Ritual_Mode**: A setting, default off, that requires a Mini_Game win or a Skip before an Exorcise completes.
- **Bargain**: An Overdue overlay action in which a Banish_Game win snoozes the Reminder by 10 minutes without adding anger.
- **Haunted_Arcade**: A section in Settings where the player can practise each Mini_Game and see best scores.
- **Repository**: The project folder `c:\Users\ishan\Desktop\kiroween`, to be published as a public GitHub repository.
- **Kiro_Directory**: The `.kiro/` folder at the Repository root.
- **Steering_Docs**: Markdown files in `.kiro/steering/` that guide Kiro's responses.
- **Agent_Hook**: A hook definition file in `.kiro/hooks/`.
- **README**: The `README.md` file at the Repository root.
- **Submission_Doc**: The file `docs/SUBMISSION.md` holding Devpost text, the Kiro usage write-up, the video script and the submission checklist.
- **Deploy_Config**: The `netlify.toml` file at the Repository root.
- **Test_Suite**: The Vitest + fast-check tests run by `npm test`.

## Requirements

### Requirement 1: Back up and restore data

**User Story:** As a user, I want to export and import my reminders and pages, so that I do not lose them when I clear my browser or switch devices.

**Priority:** P1 Should-have

#### Acceptance Criteria

1. WHEN the user selects Export in Settings, THE Exporter SHALL download a Backup_File named `haunt-me-later-backup-YYYY-MM-DD.json` containing `version` 2, `exportedAt`, all Reminders, all Pages and the settings.
2. WHEN the user selects a Backup_File to import, THE Importer SHALL parse the file and validate every Reminder against the Reminder schema and every Page against the Page schema before changing stored data.
3. IF the selected file is not valid JSON, has a `version` other than 1 or 2, or contains a Reminder or Page that fails schema validation, THEN THE Importer SHALL leave stored data unchanged and display an error message that names the problem.
4. WHEN a valid Backup_File is imported, THE Importer SHALL ask the user to choose between Merge and Replace before writing data.
5. WHEN the user chooses Merge, THE Importer SHALL add every imported Reminder and Page whose `id` is absent from stored data and keep the stored copy of every Reminder and Page whose `id` already exists.
6. WHEN the user chooses Replace, THE Importer SHALL replace all stored Reminders, Pages and settings with the imported Reminders, Pages and settings.
7. FOR ALL valid lists of Reminders, Pages and settings, exporting then importing with Replace SHALL produce Reminders, Pages and settings equal to the originals (round-trip property).
8. FOR ALL valid lists of Reminders and Pages, importing the same Backup_File twice with Merge SHALL produce the same stored Reminders and Pages as importing the file once (idempotence property).
9. WHEN a Backup_File with `version` 1 is imported, THE Importer SHALL treat the Backup_File as containing zero Pages.

### Requirement 2: Recurring reminders

**User Story:** As a user with daily medicine and monthly bills, I want reminders that repeat, so that I do not re-enter the same task every time.

**Priority:** P1 Should-have

#### Acceptance Criteria

1. THE App SHALL offer a Recurrence field in the Summon form with the options None, Daily, Weekly and Monthly, defaulting to None.
2. WHEN the user Exorcises an Active_Reminder whose Recurrence is not `none`, THE Logic_Module SHALL create a new Active_Reminder with the same title, note, type and Recurrence, a `snoozeCount` of 0, an empty `notifiedStages` list, and a `dueAt` equal to the next occurrence after the current time.
3. THE Logic_Module SHALL compute the next occurrence by adding whole periods (1 day, 7 days or 1 calendar month) to the original `dueAt` in local time until the result is later than the current time.
4. WHEN a monthly Reminder's day of month does not exist in the target month, THE Logic_Module SHALL use the last day of the target month.
5. WHEN the user Exorcises a recurring Reminder, THE App SHALL also move the completed occurrence to the Graveyard as a Tombstone.
6. FOR ALL recurring Reminders and current times, the next occurrence `dueAt` SHALL be later than the current time and SHALL keep the original local hour and minute (invariant property).
7. THE App SHALL display a repeat indicator and the Recurrence name on the card of every recurring Active_Reminder.

### Requirement 3: Calendar export for alerts when the App is closed

**User Story:** As a user, I want to add a reminder to my phone or desktop calendar, so that I still get an alert when the App is closed.

**Priority:** P1 Should-have

#### Acceptance Criteria

1. WHEN the user selects Add to calendar on an Active_Reminder, THE Calendar_Exporter SHALL download an `.ics` file containing one VEVENT with the Reminder title as SUMMARY, the note as DESCRIPTION, `dueAt` in UTC as DTSTART, and a VALARM that triggers at DTSTART.
2. WHERE the Reminder has a Recurrence other than `none`, THE Calendar_Exporter SHALL include an RRULE with FREQ set to DAILY, WEEKLY or MONTHLY.
3. THE Calendar_Exporter SHALL escape commas, semicolons, backslashes and newlines in text fields as defined in RFC 5545 section 3.3.11.
4. THE Calendar_Exporter SHALL fold content lines longer than 75 octets as defined in RFC 5545 section 3.1.
5. FOR ALL Reminder titles and notes, parsing the escaped and folded SUMMARY and DESCRIPTION values with the App's iCalendar text unescaper SHALL return the original text (round-trip property).
6. THE App SHALL show a one-line hint in Settings next to the notification status explaining that calendar export gives alerts while the App is closed.

### Requirement 4: Undo and resurrection

**User Story:** As a user, I want to undo an accidental Exorcise or delete, so that one wrong tap does not lose a task.

**Priority:** P0 Must-have

#### Acceptance Criteria

1. WHEN the user Exorcises or deletes a Reminder, or deletes a Page, THE App SHALL show an Undo_Toast for 8 seconds.
2. WHEN the user selects Undo on the Undo_Toast within 8 seconds, THE App SHALL restore the affected Reminders and Pages to their exact state before the action, including removing any next occurrence created by Requirement 2.
3. WHEN the user selects Resurrect on a Tombstone, THE App SHALL open the Summon form pre-filled with the Tombstone's title, note, type and Recurrence and a due time 24 hours after the current time.
4. WHEN the user selects Delete on a Tombstone and confirms, THE App SHALL remove that Reminder from storage.
5. THE Undo_Toast SHALL be announced to screen readers through an `aria-live="polite"` region.
6. WHILE Gentle_Mode is on, THE App SHALL show the Undo_Toast without animation.

### Requirement 5: Organize the active list

**User Story:** As a user with many reminders, I want them grouped and searchable, so that I can find what needs doing now.

**Priority:** P1 Should-have

#### Acceptance Criteria

1. THE App SHALL group Active_Reminders on the home view into Due_Groups (Overdue, Today, Tomorrow, This week, Later) by local calendar date of `dueAt`, sorted by `dueAt` within each group.
2. THE App SHALL hide a Due_Group heading when that group contains zero Reminders.
3. WHEN the user types in the search field, THE App SHALL show only Active_Reminders whose title or note contains the search text, ignoring letter case.
4. WHEN the user selects a type filter chip, THE App SHALL show only Active_Reminders of that type.
5. IF the search text and type filter match zero Active_Reminders, THEN THE App SHALL show the message "No ghosts match." and a Clear filters button.
6. FOR ALL lists of Active_Reminders and current times, the Due_Groups SHALL together contain every Active_Reminder exactly once (invariant property).
7. FOR ALL lists of Active_Reminders and filters, the filtered list SHALL be a subset of the unfiltered list and applying the same filter twice SHALL equal applying the filter once (metamorphic and idempotence properties).

### Requirement 6: Faster reminder entry

**User Story:** As a busy user, I want to add a reminder in a few taps, so that capturing a task is quicker than forgetting it.

**Priority:** P1 Should-have

#### Acceptance Criteria

1. THE App SHALL show Quick_Due_Presets above the due date field in the Summon form.
2. WHEN the user selects a Quick_Due_Preset, THE App SHALL set the due date field to the preset's local time.
3. IF a Quick_Due_Preset time is earlier than or equal to the current time, THEN THE Logic_Module SHALL move that preset to the same time on the next day.
4. WHEN the user presses the `n` key while no dialog is open and focus is outside a text field, THE App SHALL open the Summon form.
5. THE App SHALL offer a fourth snooze option, Pick a time, that accepts a custom future date and time and adds 1 to `snoozeCount`.
6. IF the custom snooze time is earlier than or equal to the current time, THEN THE App SHALL show the error "Pick a time in the future." and keep the Reminder unchanged.
7. FOR ALL Quick_Due_Presets and current times, the computed preset time SHALL be later than the current time (invariant property).

### Requirement 7: Data safety and schema migration

**User Story:** As a returning user, I want my old data to keep working after the update, so that the new features do not break my existing reminders.

**Priority:** P0 Must-have

#### Acceptance Criteria

1. WHEN the Store loads Reminders that lack the `recurrence` field, THE Store SHALL set `recurrence` to `none` for each of those Reminders.
2. WHEN the Store loads Active_Reminders that lack the `progress` field, THE Store SHALL set `progress` to `todo` for each of those Active_Reminders.
3. WHEN the Store loads Reminders that lack the `bargained` field, THE Store SHALL set `bargained` to `false` for each of those Reminders.
4. IF stored Reminder data is not a JSON array of objects, THEN THE Store SHALL keep a copy of the raw value under the key `hml.reminders.corrupt` and start with an empty Reminder list.
5. IF stored Page data under the key `hml.pages.v1` is not a JSON array of objects, THEN THE Store SHALL keep a copy of the raw value under the key `hml.pages.corrupt` and start with an empty Page list.
6. IF a `localStorage` write fails, THEN THE App SHALL show the message "Couldn't save. Export a backup now." with an Export button.
7. FOR ALL Reminders valid under the MVP schema, loading through the Store migration SHALL keep every original field value unchanged (invariant property).

### Requirement 8: Kiro directory for the submission

**User Story:** As a hackathon entrant, I want a complete `/.kiro` directory, so that judges can see how Kiro was used and the entry is not disqualified.

**Priority:** P0 Must-have

#### Acceptance Criteria

1. THE Repository SHALL contain the Kiro_Directory at the root, and `.gitignore` SHALL contain no pattern that matches `.kiro` or any path inside the Kiro_Directory.
2. THE Kiro_Directory SHALL contain this refinement spec at `.kiro/specs/haunt-me-later-refinement/` with `requirements.md`, `design.md` and `tasks.md`, and `requirements.md` SHALL describe MVP features F1–F8 as the existing baseline in the Introduction.
3. THE Kiro_Directory SHALL contain the Steering_Docs `product.md` (purpose, audience, tone "spooky, never cruel"), `design-system.md` (colors, fonts, animation rules, Gentle_Mode rules, 4.5:1 contrast rule, 3-flashes-per-second limit, sound rules) and `tech.md` (stack, file structure, pure-logic rule, test conventions).
4. THE Kiro_Directory SHALL contain an Agent_Hook that runs `npm test` when a file in `src/` or `tests/` is saved.
5. THE Kiro_Directory SHALL contain an Agent_Hook that asks Kiro to check contrast and `prefers-reduced-motion` handling when `src/style.css` or a UI file is saved.
6. THE Kiro_Directory SHALL contain an Agent_Hook that asks Kiro to update the README feature list when a `requirements.md` file is saved.

### Requirement 9: README and Kiro usage write-up

**User Story:** As a judge, I want a clear README, so that I can understand, run and test the project in a few minutes.

**Priority:** P0 Must-have

#### Acceptance Criteria

1. THE README SHALL contain the one-line pitch, the problem statement, the target audience and the hackathon category (Costume Contest).
2. THE README SHALL list every feature from MVP F1–F8 and every feature from Requirements 1–7 and 13–24 of this document that is implemented at submission time.
3. THE README SHALL contain install, run, test and build commands (`npm install`, `npm run dev`, `npm test`, `npm run build`) and the required Node.js major version.
4. THE README SHALL contain a placeholder line for the live URL and a placeholder line for the YouTube demo video URL.
5. THE README SHALL explain how judges use Demo time travel in Settings to see escalation and hear the escalating Sound_Cues without waiting.
6. THE README SHALL state that sounds and notifications play only while the App is open, that the operating system chooses the sound of System_Notifications, and that calendar export provides alerts while the App is closed.
7. THE README SHALL contain a "How Kiro was used" section covering specs, steering, hooks, vibe coding and property-based testing, with links to the files in the Kiro_Directory.
8. THE README SHALL reference the MIT `LICENSE` file and `CREDITS.md`.

### Requirement 10: Deployment and installability

**User Story:** As a judge on a phone or desktop, I want a working live URL that installs as an app, so that I can test the project without setup.

**Priority:** P0 Must-have

#### Acceptance Criteria

1. THE Deploy_Config SHALL set the build command to `npm run build` and the publish directory to `dist` for Netlify.
2. THE Deploy_Config SHALL serve `/sw.js` with the header `Cache-Control: no-cache`.
3. THE Repository SHALL contain PNG app icons at 192×192 and 512×512 pixels, and `manifest.webmanifest` SHALL list both icons.
4. THE `index.html` file SHALL contain an `apple-touch-icon` link to a 180×180 PNG icon.
5. WHEN the service worker cache list changes, THE App SHALL use a new cache name so that installed copies receive the update.
6. THE service worker SHALL include every file in `public/audio/` in the offline cache list.
7. WHEN `npm run build` runs, THE build SHALL finish with exit code 0.

### Requirement 11: Submission materials

**User Story:** As a hackathon entrant, I want the Devpost text and video plan ready in the repository, so that I can submit before the December 4, 2026, 2:00 pm PT deadline.

**Priority:** P0 Must-have

#### Acceptance Criteria

1. THE Submission_Doc SHALL contain a Devpost project description covering the problem, the solution, the features and how the App works.
2. THE Submission_Doc SHALL contain a Kiro usage write-up that answers the rules' questions for the Kiro features actually used (spec-driven development, steering, hooks, vibe coding and property-based testing).
3. THE Submission_Doc SHALL contain a line marked `[CONFIRM]` for each of MCP, Kiro powers, custom agents and Kiro CLI/Web/Crew, for the entrant to fill in or mark "not used".
4. THE Submission_Doc SHALL contain a demo video script under 3 minutes that shows the escalating sounds, the Calendar_View, the Workspace, a Mini_Game and every other P0 feature from Requirements 13–24.
5. THE Submission_Doc SHALL contain the submission checklist from §13 of `haunt-me-later-mvp.md` with each item marked done or not done.
6. THE Submission_Doc SHALL list the steps that only the entrant can perform: creating the public GitHub repository, deploying to Netlify, uploading the video to YouTube, and submitting on Devpost.

### Requirement 12: Tests for new logic

**User Story:** As a developer, I want the new logic covered by tests, so that refinements do not break existing behavior.

**Priority:** P0 Must-have

#### Acceptance Criteria

1. THE Logic_Module SHALL implement recurrence, due grouping, filtering, quick presets, backup validation, iCalendar formatting, Block and Page_Tree operations, Board moves, calendar grid and day bucketing, Sound_Cue planning and Mini_Game scoring as pure functions with the current time and any random seed passed in as parameters.
2. THE Test_Suite SHALL contain one fast-check property test for each property stated in Requirements 7.7, 13.9, 13.10, 14.5, 16.8, 16.9, 17.10, 17.11, 19.5 and 20.9, and for each property in an implemented P1 or P2 requirement (1.7, 1.8, 2.6, 3.5, 5.6, 5.7, 6.7, 15.7, 21.7, 22.6).
3. THE Test_Suite SHALL keep the existing tests in `tests/logic.test.js` passing.
4. WHEN `npm test` runs, THE Test_Suite SHALL finish with exit code 0.

### Requirement 13: Haunted pages and blocks (Grimoire)

**User Story:** As a student, I want to write notes and checklists next to my reminders, so that I can plan work in the same haunted app instead of switching to Notion.

**Priority:** P0 Must-have

#### Acceptance Criteria

1. WHEN the user selects New page in the Workspace, THE App SHALL create a Page titled "Untitled grimoire" with one empty `text` Block and open the Page for editing.
2. THE App SHALL let the user edit the Page title (1–120 characters) and pick a Page icon from a list of at least 8 spooky emoji.
3. THE App SHALL support the Block kinds `heading1`, `heading2`, `text`, `todo` and `divider` in the Page editor.
4. WHEN the user presses Enter at the end of a Block, THE App SHALL insert a new `text` Block directly after that Block and move focus to the new Block.
5. WHEN the user presses Backspace in an empty Block that is not the only Block on the Page, THE App SHALL delete that Block and move focus to the end of the previous Block.
6. WHEN the user types `# `, `## `, `[] ` or `---` at the start of a `text` Block, THE App SHALL convert that Block to `heading1`, `heading2`, `todo` or `divider` respectively and remove the typed prefix.
7. THE App SHALL offer Move up and Move down actions on every Block, reachable by keyboard (Alt+ArrowUp and Alt+ArrowDown).
8. WHEN the user edits a Page, THE Store SHALL save the Page under the key `hml.pages.v1` within 1 second of the last keystroke.
9. FOR ALL Block lists and valid positions, inserting a Block and then deleting that same Block SHALL return a Block list equal to the original (round-trip property).
10. FOR ALL Block lists and move operations, the Block list after a move SHALL contain the same Block `id`s with no duplicates and the same length as before the move (invariant property).
11. THE Workspace SHALL list all top-level Pages sorted by `updatedAt`, newest first.
12. WHEN the user deletes a Page, THE App SHALL remove that Page and all descendant Pages and show an Undo_Toast as defined in Requirement 4.

### Requirement 14: Nested pages

**User Story:** As a user with many notes, I want pages inside pages, so that I can organise subjects and projects.

**Priority:** P1 Should-have

#### Acceptance Criteria

1. WHEN the user selects Add sub-page on a Page, THE App SHALL create a Page whose `parentId` is the current Page `id` and show a link to the new Page in the parent Page.
2. THE Workspace SHALL show the Page_Tree as an expandable list in which each Page appears under its parent.
3. THE App SHALL show a breadcrumb trail from the top-level Page to the open Page.
4. IF the user moves a Page under itself or under one of its descendants, THEN THE Logic_Module SHALL reject the move and leave the Page_Tree unchanged.
5. FOR ALL Page_Trees and sequences of accepted moves, the Page_Tree SHALL stay acyclic and every `parentId` SHALL reference an existing Page or be `null` (invariant property).

### Requirement 15: Haunted kanban Board

**User Story:** As a user juggling assignments, I want to drag reminders between columns, so that I can see what I have started and what is still waiting.

**Priority:** P1 Should-have

#### Acceptance Criteria

1. THE Board SHALL show the Board_Columns Summoned, Haunting and Banished, each with a count of its cards.
2. THE Board SHALL show each Active_Reminder as a card in the Board_Column that matches the Reminder's Progress, with the Ghost, title, countdown and Haunt_Level.
3. WHEN the user drags a card between Summoned and Haunting, THE App SHALL set the Reminder's Progress to `todo` or `doing` and keep every other Reminder field unchanged.
4. WHEN the user drops a card on Banished, THE App SHALL Exorcise that Reminder using the same flow as the Exorcise button, including Ritual_Mode and the Undo_Toast.
5. THE App SHALL offer a Move to menu on every card that performs the moves in criteria 3 and 4 without dragging, for keyboard and screen reader users.
6. THE Board SHALL sort cards within each Board_Column by `dueAt`, earliest first.
7. FOR ALL Reminder lists and Board moves between Summoned and Haunting, the number of Active_Reminders SHALL stay unchanged and only the moved Reminder's Progress SHALL change (invariant property).

### Requirement 16: Calendar view

**User Story:** As a user, I want to see my ghosts on a calendar, so that I can spot busy days and plan around deadlines.

**Priority:** P0 Must-have

#### Acceptance Criteria

1. THE Calendar_View SHALL show a month grid of 42 Day_Cells (6 weeks, Monday first) covering the selected month, with Previous, Next and Today controls.
2. THE Calendar_View SHALL show each Active_Reminder in the Day_Cell that matches the local date of the Reminder's `dueAt`, colored by Haunt_Level.
3. WHEN a Day_Cell holds more than 3 Reminders, THE Calendar_View SHALL show the first 3 by `dueAt` and a "+N more" link that lists the rest.
4. WHEN the user selects an empty area of a Day_Cell dated today or later, THE App SHALL open the Summon form with the due date set to 9:00 local time on that day, or to the next whole hour when 9:00 on that day is earlier than the current time.
5. WHEN the user selects a Reminder in the Calendar_View, THE App SHALL open the Summon form for editing that Reminder.
6. WHERE the user switches on Show banished, THE Calendar_View SHALL also show Tombstones on the local date of `completedAt` in a dimmed style.
7. THE Calendar_View SHALL mark today's Day_Cell and announce each Day_Cell's date and Reminder count to screen readers.
8. FOR ALL months, the month grid SHALL contain 42 consecutive local dates starting on a Monday and SHALL include every date of the selected month (invariant property).
9. FOR ALL Reminder lists and months, bucketing Reminders into Day_Cells SHALL place every Reminder whose local due date falls inside the grid in exactly one Day_Cell (invariant property).

### Requirement 17: Haunted sound notifications

**User Story:** As a chronic snoozer, I want reminders that I can hear getting scarier, so that I notice them without staring at the screen.

**Priority:** P0 Must-have

#### Acceptance Criteria

1. WHEN an Active_Reminder enters Time_Stage 1 (Restless), THE Sound_Engine SHALL play `hit-high.mp3`.
2. WHEN an Active_Reminder enters Time_Stage 2 (Furious), THE Sound_Engine SHALL play `ghost-moan.mp3`.
3. WHEN an Active_Reminder enters Time_Stage 3 (Overdue), THE Sound_Engine SHALL play `hit-bassy.mp3` followed by `ghost-moan.mp3`.
4. THE Logic_Module SHALL set each Sound_Cue volume to `base × (0.5 + 0.5 × Haunt_Level / 3) × Master_Volume / 100`, where `base` is 0.4 for Time_Stage 1, 0.7 for Time_Stage 2 and 1.0 for Time_Stage 3.
5. WHILE the Sound setting is off, THE Sound_Engine SHALL play no sound.
6. WHILE Gentle_Mode is on and the Sound setting is on, THE Sound_Engine SHALL replace every Sound_Cue with one soft synthesized chime at 30% of Master_Volume and SHALL stop the ambience loop.
7. THE App SHALL offer in Settings a Master_Volume slider and a Test sound button that plays the Time_Stage 3 Sound_Cue at the current Master_Volume.
8. IF a Sound_Cue is due before Audio_Unlock, THEN THE App SHALL show the banner "Tap anywhere to let the ghosts speak" and, on Audio_Unlock, play the most recent pending Sound_Cue when that Reminder is still active and in the same Time_Stage.
9. WHEN an Active_Reminder enters Time_Stage 2 or 3 and System_Notification permission is granted, THE App SHALL show a System_Notification with the ghost line for that Reminder type, tagged with the Reminder `id`, and WHEN the user selects that System_Notification, THE App SHALL focus the App window and open that Reminder.
10. FOR ALL Reminders, Time_Stages, Haunt_Levels and Master_Volume values, the planned Sound_Cue volume SHALL lie between 0 and 1 and SHALL not decrease when Haunt_Level increases (invariant and metamorphic property).
11. FOR ALL Reminders and sequences of increasing current times with the same `dueAt`, the Logic_Module SHALL plan at most one Sound_Cue per Time_Stage (idempotence property).
12. WHILE an Active_Reminder is Overdue, the overlay is visible and the App tab is visible, THE Sound_Engine SHALL replay the Time_Stage 3 Sound_Cue every 5 minutes, up to 3 replays per `dueAt`.

### Requirement 18: Ambience that follows the haunting

**User Story:** As a user, I want the background ambience to grow with my most urgent ghost, so that the mood of the app tells me how behind I am.

**Priority:** P1 Should-have

#### Acceptance Criteria

1. WHILE the music setting is on and Gentle_Mode is off, THE Sound_Engine SHALL set the `ambience.ogg` volume to `(0.10 + 0.08 × highest Haunt_Level among Active_Reminders) × Master_Volume / 100`.
2. WHILE zero Active_Reminders exist, THE Sound_Engine SHALL set the ambience volume to `0.10 × Master_Volume / 100`.
3. WHEN the highest Haunt_Level changes, THE Sound_Engine SHALL fade the ambience to the new volume over 2 seconds.

### Requirement 19: Overdue overlay "Hide for now"

**User Story:** As a user, I want to hide the overdue haunting for a few minutes, so that I can open my notes or calendar to finish the task.

**Priority:** P0 Must-have

#### Acceptance Criteria

1. THE Overdue overlay SHALL show a Hide for 5 minutes button next to Exorcise and Haunt me later.
2. WHEN the user selects Hide for 5 minutes, THE App SHALL close the overlay without changing the Reminder's `dueAt`, `snoozeCount` or `notifiedStages`.
3. WHILE the overlay is hidden for a Reminder, THE App SHALL keep showing that Reminder's card at the Overdue stage and SHALL pause the replays from Requirement 17.12.
4. WHEN 5 minutes pass after Hide for 5 minutes, or the App is reopened, THE App SHALL show the overlay again for every Reminder that is still Overdue.
5. FOR ALL Reminders and hide actions, hiding the overlay SHALL leave the Reminder object equal to the Reminder before the hide action (invariant property).

### Requirement 20: Banish mini game

**User Story:** As a procrastinator, I want a quick game when I finish or bargain over a task, so that dealing with reminders feels like play.

**Priority:** P0 Must-have

#### Acceptance Criteria

1. WHEN a Banish_Game starts, THE App SHALL show a 3×3 grid and spawn one Ghost at a time in a cell chosen by the Seeded_RNG, with a new Ghost every 800 ms for 15 seconds.
2. WHEN the player taps a spawned Ghost or presses the number key 1–9 that matches the Ghost's cell, THE App SHALL count a hit and remove that Ghost.
3. WHEN the player taps an empty cell or presses the number key of an empty cell, THE App SHALL count a miss.
4. THE Logic_Module SHALL compute the score as `max(0, hits × 100 − misses × 25)` and SHALL declare a win when hits are at least `5 + 2 × Haunt_Level` of the linked Reminder, or 5 for a practice game.
5. WHERE Ritual_Mode is on, WHEN the user Exorcises a Reminder, THE App SHALL start a Banish_Game and complete the Exorcise after a win or a Skip.
6. WHEN the user selects Bargain on the Overdue overlay for a Reminder whose `bargained` is `false`, THE App SHALL start a Banish_Game, and after a win THE App SHALL move `dueAt` to 10 minutes after the current time, leave `snoozeCount` unchanged and set `bargained` to `true`.
7. IF the player loses a Bargain Banish_Game, THEN THE App SHALL set `bargained` to `true`, leave `dueAt` and `snoozeCount` unchanged and show the line "The ghost refuses your bargain."
8. THE App SHALL show a Skip button on every Mini_Game screen, and WHILE Gentle_Mode is on THE App SHALL run Mini_Games without flicker or sound and with the time limit doubled.
9. FOR ALL hit and miss counts, the score SHALL be at least 0, adding one hit SHALL increase the score by 100, and the same seed SHALL produce the same spawn sequence with every cell index between 0 and 8 (invariant, metamorphic and model-based properties).

### Requirement 21: Typing exorcism mini game

**User Story:** As a user, I want to type an incantation to banish a ghost, so that finishing a task takes a deliberate moment.

**Priority:** P1 Should-have

#### Acceptance Criteria

1. WHEN a Typing_Exorcism starts, THE App SHALL show the Reminder title as the incantation and a countdown of `10 + 0.5 × title length` seconds.
2. THE Logic_Module SHALL treat the typed text as matching when the typed text equals the incantation after both are converted to lower case, trimmed and have runs of whitespace collapsed to one space.
3. WHEN the typed text matches before the countdown ends, THE App SHALL declare a win.
4. IF the countdown ends before the typed text matches, THEN THE App SHALL declare a loss and offer Retry and Skip.
5. WHERE Ritual_Mode is on, THE App SHALL let the user choose between Banish_Game and Typing_Exorcism in Settings as the Ritual_Mode game.
6. THE App SHALL highlight each correctly typed character of the incantation in ectoplasm green (`#7CFFB2`).
7. FOR ALL strings, normalizing twice SHALL equal normalizing once, and every title SHALL match itself (idempotence and invariant properties).

### Requirement 22: Memory match mini game

**User Story:** As a user taking a break, I want a short memory game, so that the app is fun to open even when nothing is due.

**Priority:** P2 Stretch

#### Acceptance Criteria

1. WHEN a Memory_Game starts, THE App SHALL deal 8 face-down cards, two for each ghost type, in an order produced by the Seeded_RNG.
2. WHEN the player turns over two cards of the same ghost type, THE App SHALL keep both cards face up.
3. WHEN the player turns over two cards of different ghost types, THE App SHALL turn both cards face down after 1 second.
4. WHEN all 8 cards are face up, THE App SHALL declare a win and record the number of turns.
5. THE App SHALL let the player turn cards with Tab and Enter as well as by tapping.
6. FOR ALL seeds, the dealt deck SHALL be a permutation containing each ghost type exactly twice (invariant property).

### Requirement 23: Haunted Arcade and Ghost_Blocks

**User Story:** As a user, I want to practise mini games and link reminders inside my notes, so that the workspace and the ghosts feel like one app.

**Priority:** P2 Stretch

#### Acceptance Criteria

1. THE Haunted_Arcade SHALL list every implemented Mini_Game with a Play button and the best score or fewest turns stored in settings.
2. WHEN the user selects Summon as ghost on a `todo` Block, THE App SHALL open the Summon form with the title set to the Block text and, after the Reminder is saved, convert the Block to a Ghost_Block linked to the new Reminder.
3. THE App SHALL show each Ghost_Block with the linked Reminder's Ghost, countdown and Haunt_Level, updated on the same 30-second cycle as the home view.
4. WHEN the linked Reminder of a Ghost_Block is Exorcised, THE App SHALL show the Ghost_Block as checked with the text "Banished".
5. IF the linked Reminder of a Ghost_Block no longer exists, THEN THE App SHALL show the Ghost_Block as plain text with the label "This ghost has moved on."

### Requirement 24: Navigation and responsive layout for new views

**User Story:** As a phone user, I want to reach every view with one tap, so that the new features are easy to find.

**Priority:** P0 Must-have

#### Acceptance Criteria

1. THE Navigation_Bar SHALL show the entries Home, Calendar, Board, Pages, Graveyard and Settings, omitting any view that is not implemented.
2. WHILE the viewport is narrower than 600px, THE Navigation_Bar SHALL appear as a bottom bar with an icon and a text label for each entry.
3. THE App SHALL store the current view in the URL hash (for example `#/calendar`) and SHALL open the view named in the hash on load.
4. THE App SHALL make every new view usable from 360px wide phones to desktop without horizontal scrolling.
5. THE App SHALL keep text contrast at 4.5:1 or higher and flicker at 3 flashes per second or fewer in every new view.
6. WHILE Gentle_Mode is on or the OS requests reduced motion, THE App SHALL show every new view without flicker or jump-scare animation.
